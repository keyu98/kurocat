use std::cell::Cell;
use std::ffi::c_void;
use std::fs::File;
use std::io::{self, BufWriter, Write};
use std::mem::size_of;
use std::path::Path;
use std::ptr::{null, null_mut};
use std::sync::OnceLock;
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::DwmFlush;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Media::Audio::{PlaySoundA, SND_MEMORY, SND_NODEFAULT};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, SetCapture, VK_ESCAPE};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

const CLEAR_COLOR: u32 = 0x00010001;

#[derive(Clone, Copy)]
pub(super) struct Region {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

impl Region {
    fn rectangle(self) -> RECT {
        RECT {
            left: self.x,
            top: self.y,
            right: self.x + self.width,
            bottom: self.y + self.height,
        }
    }

    fn between(a: POINT, b: POINT) -> Self {
        Self {
            x: a.x.min(b.x),
            y: a.y.min(b.y),
            width: (a.x - b.x).abs(),
            height: (a.y - b.y).abs(),
        }
    }
}

struct Selector {
    bounds: Region,
    anchor: Cell<Option<POINT>>,
    area: Cell<Option<Region>>,
}

impl Selector {
    unsafe fn point(&self) -> Option<POINT> {
        let mut point = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut point) == 0 {
            return None;
        }
        point.x = (point.x - self.bounds.x).clamp(0, self.bounds.width);
        point.y = (point.y - self.bounds.y).clamp(0, self.bounds.height);
        Some(point)
    }
}

unsafe extern "system" fn selector_proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if message == WM_NCCREATE {
        let creation = &*(lparam as *const CREATESTRUCTW);
        SetWindowLongPtrW(window, GWLP_USERDATA, creation.lpCreateParams as isize);
        return 1;
    }
    let selector = GetWindowLongPtrW(window, GWLP_USERDATA) as *const Selector;
    let Some(selector) = selector.as_ref() else {
        return DefWindowProcW(window, message, wparam, lparam);
    };
    match message {
        WM_LBUTTONDOWN => {
            selector.anchor.set(selector.point());
            SetCapture(window);
        }
        WM_MOUSEMOVE if selector.anchor.get().is_some() => {
            if let (Some(a), Some(b)) = (selector.anchor.get(), selector.point()) {
                selector.area.set(Some(Region::between(a, b)));
                InvalidateRect(window, null(), 0);
            }
        }
        WM_LBUTTONUP if selector.anchor.get().is_some() => {
            let area = selector
                .anchor
                .take()
                .zip(selector.point())
                .map(|(a, b)| Region::between(a, b));
            if area.is_some_and(|area| area.width >= 2 && area.height >= 2) {
                selector.area.set(area);
                DestroyWindow(window);
            } else {
                selector.area.set(None);
                windows_sys::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture();
                InvalidateRect(window, null(), 0);
            }
        }
        WM_KEYDOWN if wparam == usize::from(VK_ESCAPE) => cancel(window, selector),
        WM_TIMER if GetAsyncKeyState(i32::from(VK_ESCAPE)) < 0 => cancel(window, selector),
        WM_RBUTTONDOWN | WM_CLOSE | WM_DISPLAYCHANGE => cancel(window, selector),
        WM_CAPTURECHANGED if selector.anchor.take().is_some() => {
            selector.area.set(None);
            InvalidateRect(window, null(), 0);
        }
        WM_ERASEBKGND => return 1,
        WM_PAINT => {
            let mut paint: PAINTSTRUCT = std::mem::zeroed();
            let dc = BeginPaint(window, &mut paint);
            FillRect(dc, &paint.rcPaint, GetStockObject(BLACK_BRUSH).cast());
            if let Some(area) = selector.area.get() {
                let rect = area.rectangle();
                let clear = CreateSolidBrush(CLEAR_COLOR);
                FillRect(dc, &rect, clear);
                DeleteObject(clear.cast());
                FrameRect(dc, &rect, GetStockObject(WHITE_BRUSH).cast());
            }
            EndPaint(window, &paint);
        }
        _ => return DefWindowProcW(window, message, wparam, lparam),
    }
    0
}

unsafe fn cancel(window: HWND, selector: &Selector) {
    selector.anchor.set(None);
    selector.area.set(None);
    DestroyWindow(window);
}

pub(super) fn select_region() -> Result<Option<Region>, String> {
    // The picker covers the Win32 virtual desktop in physical pixels, including negative origins.
    let result = unsafe { run_selector() };
    result.map_err(|error| format!("无法打开截图选区（{error}）"))
}

unsafe fn run_selector() -> io::Result<Option<Region>> {
    static CLASS: OnceLock<Vec<u16>> = OnceLock::new();
    let class = CLASS.get_or_init(|| "KuroCatCaptureSelector\0".encode_utf16().collect());
    let instance = GetModuleHandleW(null());
    let cursor = LoadCursorW(null_mut(), IDC_CROSS);
    let definition = WNDCLASSW {
        lpfnWndProc: Some(selector_proc),
        hInstance: instance,
        lpszClassName: class.as_ptr(),
        hCursor: cursor,
        ..std::mem::zeroed()
    };
    if RegisterClassW(&definition) == 0 {
        let error = io::Error::last_os_error();
        if error.raw_os_error()
            != Some(windows_sys::Win32::Foundation::ERROR_CLASS_ALREADY_EXISTS as i32)
        {
            return Err(error);
        }
    }

    let bounds = Region {
        x: GetSystemMetrics(SM_XVIRTUALSCREEN),
        y: GetSystemMetrics(SM_YVIRTUALSCREEN),
        width: GetSystemMetrics(SM_CXVIRTUALSCREEN),
        height: GetSystemMetrics(SM_CYVIRTUALSCREEN),
    };
    // The window procedure borrows this state until the HWND is destroyed.
    let selector = Selector {
        bounds,
        anchor: Cell::new(None),
        area: Cell::new(None),
    };
    let window = CreateWindowExW(
        WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
        class.as_ptr(),
        null(),
        WS_POPUP,
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
        null_mut(),
        null_mut(),
        instance,
        (&selector as *const Selector).cast(),
    );
    if window.is_null() {
        return Err(io::Error::last_os_error());
    }
    if SetLayeredWindowAttributes(window, CLEAR_COLOR, 100, LWA_ALPHA | LWA_COLORKEY) == 0
        || SetTimer(window, 1, 30, None) == 0
    {
        let error = io::Error::last_os_error();
        DestroyWindow(window);
        return Err(error);
    }
    ShowWindow(window, SW_SHOW);
    SetForegroundWindow(window);
    let mut message: MSG = std::mem::zeroed();
    while IsWindow(window) != 0 {
        match GetMessageW(&mut message, null_mut(), 0, 0) {
            -1 => {
                let error = io::Error::last_os_error();
                DestroyWindow(window);
                return Err(error);
            }
            0 => {
                DestroyWindow(window);
                return Ok(None);
            }
            _ => {
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
    }
    // Wait until DWM removes the picker before sampling the desktop.
    let _ = DwmFlush();
    Ok(selector.area.get().map(|local| Region {
        x: local.x + bounds.x,
        y: local.y + bounds.y,
        ..local
    }))
}

#[derive(Default)]
struct Bitmap {
    screen: HDC,
    memory: HDC,
    image: HBITMAP,
    previous: HGDIOBJ,
}

impl Drop for Bitmap {
    fn drop(&mut self) {
        unsafe {
            if !self.memory.is_null() {
                if !self.previous.is_null() {
                    SelectObject(self.memory, self.previous);
                }
                DeleteDC(self.memory);
            }
            if !self.image.is_null() {
                DeleteObject(self.image.cast());
            }
            if !self.screen.is_null() {
                ReleaseDC(null_mut(), self.screen);
            }
        }
    }
}

fn desktop_pixels(area: Region, write: impl FnOnce(&[u8]) -> io::Result<()>) -> io::Result<()> {
    let length = (area.width as usize)
        .checked_mul(area.height as usize)
        .and_then(|count| count.checked_mul(4))
        .ok_or_else(|| io::Error::other("截图区域过大"))?;
    unsafe {
        let mut bitmap = Bitmap {
            screen: GetDC(null_mut()),
            ..Bitmap::default()
        };
        if bitmap.screen.is_null() {
            return Err(io::Error::last_os_error());
        }
        bitmap.memory = CreateCompatibleDC(bitmap.screen);
        if bitmap.memory.is_null() {
            return Err(io::Error::last_os_error());
        }
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: area.width,
                biHeight: -area.height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..std::mem::zeroed()
            },
            bmiColors: std::mem::zeroed(),
        };
        let mut bits: *mut c_void = null_mut();
        bitmap.image = CreateDIBSection(
            bitmap.screen,
            &info,
            DIB_RGB_COLORS,
            &mut bits,
            null_mut(),
            0,
        );
        if bitmap.image.is_null() || bits.is_null() {
            return Err(io::Error::last_os_error());
        }
        bitmap.previous = SelectObject(bitmap.memory, bitmap.image.cast());
        if bitmap.previous.is_null()
            || BitBlt(
                bitmap.memory,
                0,
                0,
                area.width,
                area.height,
                bitmap.screen,
                area.x,
                area.y,
                SRCCOPY | CAPTUREBLT,
            ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        GdiFlush();
        write(std::slice::from_raw_parts(bits.cast(), length))
    }
}

pub(super) fn save_png(area: Region, path: &Path) -> Result<(), String> {
    desktop_pixels(area, |pixels| {
        let file = File::create(path)?;
        let mut png =
            png::Encoder::new(BufWriter::new(file), area.width as u32, area.height as u32);
        png.set_color(png::ColorType::Rgb);
        let mut writer = png.write_header()?;
        let mut stream = writer.stream_writer()?;
        let mut row = Vec::with_capacity(area.width as usize * 3);
        for pixels in pixels.chunks_exact(area.width as usize * 4) {
            row.clear();
            for pixel in pixels.chunks_exact(4) {
                row.extend_from_slice(&[pixel[2], pixel[1], pixel[0]]);
            }
            stream.write_all(&row)?;
        }
        stream.finish()?;
        writer.finish()?;
        Ok(())
    })
    .map_err(|error| format!("无法读取或保存截图（{error}）"))
}

pub(super) fn play_shutter() {
    const RATE: u32 = 22_050;
    const FRAMES: u32 = RATE / 8;
    const SIZE: u32 = FRAMES * 2;
    let mut wav = Vec::with_capacity(44 + SIZE as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + SIZE).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&[1, 0, 1, 0]); // PCM mono
    wav.extend_from_slice(&RATE.to_le_bytes());
    wav.extend_from_slice(&(RATE * 2).to_le_bytes());
    wav.extend_from_slice(&[2, 0, 16, 0]); // 16 bit samples
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&SIZE.to_le_bytes());
    let mut seed = 7u32;
    for i in 0..FRAMES {
        let t = f64::from(i) / f64::from(RATE);
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let noise = f64::from(seed >> 16) / 32_768.0 - 1.0;
        let (decay, gain) = if t < 0.043 {
            (t, 1.0)
        } else {
            (t - 0.043, 0.58)
        };
        let tone = (decay * 1_650.0).sin() * 0.27;
        let sample = (noise * 0.73 + tone) * gain * (-decay * 145.0).exp();
        let sample = (sample * 22_000.0) as i16;
        wav.extend_from_slice(&sample.to_le_bytes());
    }
    // Synchronous on the capture worker so the PCM buffer lives until playback completes.
    unsafe { PlaySoundA(wav.as_ptr(), null_mut(), SND_MEMORY | SND_NODEFAULT) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reverse_drag_has_top_left_origin_and_positive_dimensions() {
        let area = Region::between(POINT { x: 240, y: 180 }, POINT { x: 51, y: 97 });
        assert_eq!((area.x, area.y, area.width, area.height), (51, 97, 189, 83));
    }
}
