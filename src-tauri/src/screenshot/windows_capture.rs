use std::cell::Cell;
use std::ffi::c_void;
use std::io;
use std::mem::size_of;
use std::ptr::{null, null_mut};
use std::sync::OnceLock;
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::DwmFlush;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Media::Audio::{PlaySoundA, SND_MEMORY, SND_NODEFAULT};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, ReleaseCapture, SetCapture, VK_ESCAPE, VK_RETURN,
};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

#[derive(Clone, Copy, Default, PartialEq, Eq)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

impl Rect {
    fn at(left: i32, top: i32, width: i32, height: i32) -> Self {
        Self {
            left,
            top,
            right: left + width,
            bottom: top + height,
        }
    }

    fn between(a: POINT, b: POINT) -> Self {
        Self {
            left: a.x.min(b.x),
            top: a.y.min(b.y),
            right: a.x.max(b.x),
            bottom: a.y.max(b.y),
        }
    }

    fn width(self) -> i32 {
        self.right - self.left
    }
    fn height(self) -> i32 {
        self.bottom - self.top
    }
    fn empty(self) -> bool {
        self.width() <= 0 || self.height() <= 0
    }
    fn selectable(self) -> bool {
        self.width() >= 2 && self.height() >= 2
    }

    fn contains(self, p: POINT) -> bool {
        p.x >= self.left && p.x < self.right && p.y >= self.top && p.y < self.bottom
    }

    fn native(self) -> RECT {
        RECT {
            left: self.left,
            top: self.top,
            right: self.right,
            bottom: self.bottom,
        }
    }

    fn intersection(self, other: Self) -> Self {
        Self {
            left: self.left.max(other.left),
            top: self.top.max(other.top),
            right: self.right.min(other.right),
            bottom: self.bottom.min(other.bottom),
        }
    }

    fn bands_excluding(self, other: Self) -> [Self; 4] {
        let kept = self.intersection(other);
        if kept.empty() {
            return [self, Self::default(), Self::default(), Self::default()];
        }
        [
            Self {
                bottom: kept.top,
                ..self
            },
            Self {
                top: kept.bottom,
                ..self
            },
            Self {
                top: kept.top,
                bottom: kept.bottom,
                right: kept.left,
                ..self
            },
            Self {
                top: kept.top,
                bottom: kept.bottom,
                left: kept.right,
                ..self
            },
        ]
    }

    fn inset(self, border: i32) -> Self {
        Self {
            left: self.left + border,
            top: self.top + border,
            right: self.right - border,
            bottom: self.bottom - border,
        }
    }
}

struct Screen(HDC);

impl Drop for Screen {
    fn drop(&mut self) {
        unsafe {
            ReleaseDC(null_mut(), self.0);
        }
    }
}

struct Bitmap {
    memory: HDC,
    handle: HBITMAP,
    previous: HGDIOBJ,
    bits: *mut u8,
    length: usize,
}

impl Bitmap {
    unsafe fn new(screen: HDC, width: i32, height: i32, length: usize) -> io::Result<Self> {
        let mut bitmap = Self {
            memory: CreateCompatibleDC(screen),
            handle: null_mut(),
            previous: null_mut(),
            bits: null_mut(),
            length,
        };
        if bitmap.memory.is_null() {
            return Err(io::Error::last_os_error());
        }
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..std::mem::zeroed()
            },
            bmiColors: std::mem::zeroed(),
        };
        let mut bits: *mut c_void = null_mut();
        bitmap.handle = CreateDIBSection(screen, &info, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        if bitmap.handle.is_null() || bits.is_null() {
            return Err(io::Error::last_os_error());
        }
        bitmap.bits = bits.cast();
        bitmap.previous = SelectObject(bitmap.memory, bitmap.handle.cast());
        if bitmap.previous.is_null() {
            return Err(io::Error::last_os_error());
        }
        Ok(bitmap)
    }

    fn pixels(&self) -> &[u8] {
        // All painting and pixel access happen on the picker worker. The DIB owns this allocation.
        unsafe { std::slice::from_raw_parts(self.bits, self.length) }
    }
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
            if !self.handle.is_null() {
                DeleteObject(self.handle.cast());
            }
        }
    }
}

pub(super) struct Desktop {
    bounds: Rect,
    original: Bitmap,
    dpi: i32,
}

impl Desktop {
    fn dimmed(&self) -> io::Result<Bitmap> {
        let source = self.original.pixels();
        let bitmap = unsafe {
            Bitmap::new(
                self.original.memory,
                self.bounds.width(),
                self.bounds.height(),
                source.len(),
            )?
        };
        // The newly created DIB is not used for painting until preparation finishes.
        let destination = unsafe { std::slice::from_raw_parts_mut(bitmap.bits, source.len()) };
        for (source, target) in source.chunks_exact(4).zip(destination.chunks_exact_mut(4)) {
            for channel in 0..3 {
                target[channel] = (u16::from(source[channel]) * 5 / 8) as u8;
            }
        }
        Ok(bitmap)
    }
}

pub(super) fn freeze_desktop() -> io::Result<Desktop> {
    unsafe {
        let bounds = Rect::at(
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN),
            GetSystemMetrics(SM_CYVIRTUALSCREEN),
        );
        if bounds.empty() {
            return Err(io::Error::other("找不到可截图的显示器"));
        }
        let width = bounds.width();
        let height = bounds.height();
        let length = (width as usize)
            .checked_mul(height as usize)
            .and_then(|area| area.checked_mul(4))
            .filter(|size| *size <= isize::MAX as usize)
            .ok_or_else(|| io::Error::other("截图区域过大"))?;
        let _ = DwmFlush();
        let dc = GetDC(null_mut());
        if dc.is_null() {
            return Err(io::Error::last_os_error());
        }
        let screen = Screen(dc);
        let original = Bitmap::new(screen.0, width, height, length)?;
        if BitBlt(
            original.memory,
            0,
            0,
            width,
            height,
            screen.0,
            bounds.left,
            bounds.top,
            SRCCOPY | CAPTUREBLT,
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        GdiFlush();
        let dpi = GetDeviceCaps(screen.0, LOGPIXELSX as i32).max(96);
        Ok(Desktop {
            bounds,
            original,
            dpi,
        })
    }
}

pub(super) fn show_pet_above(hwnd: isize) -> Result<(), String> {
    let window = hwnd as HWND;
    unsafe {
        ShowWindow(window, SW_SHOWNOACTIVATE);
        if SetWindowPos(
            window,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        ) == 0
        {
            return Err(format!(
                "无法将桌宠显示在截图选区上方（{}）",
                io::Error::last_os_error()
            ));
        }
    }
    Ok(())
}

#[derive(Clone, Copy)]
struct Drag {
    anchor: POINT,
    original: Rect,
    moving: bool,
}

struct Picker<'a> {
    desktop: &'a Desktop,
    dimmed: Bitmap,
    area: Cell<Rect>,
    drag: Cell<Option<Drag>>,
    accepted: Cell<bool>,
    confirm: Cell<HWND>,
    cancel: Cell<HWND>,
    hint: Rect,
}

impl Picker<'_> {
    fn px(&self, points: i32) -> i32 {
        points * self.desktop.dpi / 96
    }

    unsafe fn cursor(&self) -> Option<(POINT, POINT)> {
        let mut global = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut global) == 0 {
            return None;
        }
        let bounds = self.desktop.bounds;
        let local = POINT {
            x: (global.x - bounds.left).clamp(0, bounds.width()),
            y: (global.y - bounds.top).clamp(0, bounds.height()),
        };
        Some((global, local))
    }

    unsafe fn set_area(&self, window: HWND, next: Rect) {
        let old = self.area.replace(next);
        if next == old {
            return;
        }
        // Invalidate only the changing light/dark strips and the old and new outlines.
        let border = self.px(1);
        for dirty in old
            .bands_excluding(next)
            .into_iter()
            .chain(next.bands_excluding(old))
            .chain(old.bands_excluding(old.inset(border)))
            .chain(next.bands_excluding(next.inset(border)))
        {
            if !dirty.empty() {
                InvalidateRect(window, &dirty.native(), 0);
            }
        }
    }

    unsafe fn update_drag(&self, window: HWND, current: POINT) {
        let Some(drag) = self.drag.get() else {
            return;
        };
        let next = if drag.moving {
            let dx = current.x - drag.anchor.x;
            let dy = current.y - drag.anchor.y;
            let area = drag.original;
            Rect::at(
                (area.left + dx).clamp(0, self.desktop.bounds.width() - area.width()),
                (area.top + dy).clamp(0, self.desktop.bounds.height() - area.height()),
                area.width(),
                area.height(),
            )
        } else {
            Rect::between(drag.anchor, current)
        };
        self.set_area(window, next);
    }

    unsafe fn show_actions(&self, global: POINT) {
        let area = self.area.get();
        if !area.selectable() {
            return;
        }
        let monitor = monitor_rect(self.desktop.bounds, global);
        let confirm_w = self.px(94);
        let cancel_w = self.px(64);
        let height = self.px(34);
        let gap = self.px(6);
        let width = confirm_w + cancel_w + gap;
        let left =
            (area.right - width).clamp(monitor.left, (monitor.right - width).max(monitor.left));
        let below = area.bottom + gap;
        let above = area.top - gap - height;
        let top = if below + height <= monitor.bottom {
            below
        } else {
            above
        }
        .clamp(monitor.top, (monitor.bottom - height).max(monitor.top));
        SetWindowPos(
            self.cancel.get(),
            null_mut(),
            left,
            top,
            cancel_w,
            height,
            SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        SetWindowPos(
            self.confirm.get(),
            null_mut(),
            left + cancel_w + gap,
            top,
            confirm_w,
            height,
            SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }

    unsafe fn finish(&self, window: HWND, save: bool) {
        if !save || (self.drag.get().is_none() && self.area.get().selectable()) {
            self.accepted.set(save);
            DestroyWindow(window);
        }
    }

    unsafe fn paint(&self, window: HWND) {
        let mut paint: PAINTSTRUCT = std::mem::zeroed();
        let dc = BeginPaint(window, &mut paint);
        let dirty = Rect::between(
            POINT {
                x: paint.rcPaint.left,
                y: paint.rcPaint.top,
            },
            POINT {
                x: paint.rcPaint.right,
                y: paint.rcPaint.bottom,
            },
        );
        paint_bitmap(dc, &self.dimmed, dirty);
        let area = self.area.get();
        if !area.empty() {
            paint_bitmap(dc, &self.desktop.original, dirty.intersection(area));
            let border = self.px(1);
            for band in area.bands_excluding(area.inset(border)) {
                FillRect(dc, &band.native(), GetStockObject(WHITE_BRUSH).cast());
            }
        } else if self.drag.get().is_none() {
            let mut rect = self.hint.native();
            FillRect(dc, &rect, GetStockObject(BLACK_BRUSH).cast());
            SetTextColor(dc, 0x00ffffff);
            SetBkMode(dc, TRANSPARENT as i32);
            SelectObject(dc, GetStockObject(DEFAULT_GUI_FONT));
            DrawTextW(
                dc,
                windows_sys::w!("拖动选择区域 · Esc 取消"),
                -1,
                &mut rect,
                DT_CENTER | DT_VCENTER | DT_SINGLELINE,
            );
        }
        EndPaint(window, &paint);
    }
}

unsafe fn paint_bitmap(dc: HDC, bitmap: &Bitmap, rect: Rect) {
    if !rect.empty() {
        BitBlt(
            dc,
            rect.left,
            rect.top,
            rect.width(),
            rect.height(),
            bitmap.memory,
            rect.left,
            rect.top,
            SRCCOPY,
        );
    }
}

unsafe fn monitor_rect(desktop: Rect, point: POINT) -> Rect {
    let monitor = MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST);
    let mut info: MONITORINFO = std::mem::zeroed();
    info.cbSize = size_of::<MONITORINFO>() as u32;
    if GetMonitorInfoW(monitor, &mut info) != 0 {
        Rect::at(
            info.rcMonitor.left - desktop.left,
            info.rcMonitor.top - desktop.top,
            info.rcMonitor.right - info.rcMonitor.left,
            info.rcMonitor.bottom - info.rcMonitor.top,
        )
    } else {
        Rect::at(0, 0, desktop.width(), desktop.height())
    }
}

unsafe extern "system" fn picker_proc(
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
    let pointer = GetWindowLongPtrW(window, GWLP_USERDATA) as *const Picker<'_>;
    let Some(picker) = pointer.as_ref() else {
        return DefWindowProcW(window, message, wparam, lparam);
    };
    match message {
        WM_LBUTTONDOWN => {
            if let Some((_, anchor)) = picker.cursor() {
                let original = picker.area.get();
                let moving = original.contains(anchor);
                picker.drag.set(Some(Drag {
                    anchor,
                    original,
                    moving,
                }));
                ShowWindow(picker.confirm.get(), SW_HIDE);
                ShowWindow(picker.cancel.get(), SW_HIDE);
                InvalidateRect(window, &picker.hint.native(), 0);
                if !moving {
                    picker.set_area(window, Rect::default());
                }
                SetCapture(window);
            }
        }
        WM_MOUSEMOVE if picker.drag.get().is_some() => {
            if let Some((_, local)) = picker.cursor() {
                picker.update_drag(window, local);
            }
        }
        WM_LBUTTONUP if picker.drag.get().is_some() => {
            if let Some((global, local)) = picker.cursor() {
                picker.update_drag(window, local);
                picker.drag.set(None);
                if picker.area.get().selectable() {
                    picker.show_actions(global);
                } else {
                    picker.set_area(window, Rect::default());
                    InvalidateRect(window, &picker.hint.native(), 0);
                }
            }
            ReleaseCapture();
        }
        WM_CAPTURECHANGED => {
            if let Some(drag) = picker.drag.take() {
                picker.set_area(window, drag.original);
                if let Some((global, _)) = picker.cursor() {
                    picker.show_actions(global);
                }
                InvalidateRect(window, &picker.hint.native(), 0);
            }
        }
        WM_SETCURSOR if wparam as HWND == window => {
            let moving = picker
                .cursor()
                .is_some_and(|(_, local)| picker.area.get().contains(local));
            SetCursor(LoadCursorW(
                null_mut(),
                if moving { IDC_SIZEALL } else { IDC_CROSS },
            ));
            return 1;
        }
        WM_COMMAND if (wparam & 0xffff) == 1 => picker.finish(window, true),
        WM_COMMAND if (wparam & 0xffff) == 2 => picker.finish(window, false),
        WM_RBUTTONDOWN | WM_CLOSE | WM_DISPLAYCHANGE => picker.finish(window, false),
        WM_TIMER if GetAsyncKeyState(i32::from(VK_ESCAPE)) < 0 => picker.finish(window, false),
        WM_ERASEBKGND => return 1,
        WM_PAINT => picker.paint(window),
        _ => return DefWindowProcW(window, message, wparam, lparam),
    }
    0
}

struct PickerWindow(HWND);

impl Drop for PickerWindow {
    fn drop(&mut self) {
        unsafe {
            if IsWindow(self.0) != 0 {
                DestroyWindow(self.0);
            }
        }
    }
}

pub(super) fn select(
    desktop: Desktop,
    on_shown: impl FnOnce() -> Result<(), String>,
) -> Result<Option<image::DynamicImage>, String> {
    let area = unsafe { select_area(&desktop, on_shown) }?;
    let Some(area) = area else {
        return Ok(None);
    };
    let stride = desktop.bounds.width() as usize * 4;
    Ok(Some(
        crop_bgrx(desktop.original.pixels(), stride, area).into(),
    ))
}

fn crop_bgrx(pixels: &[u8], stride: usize, area: Rect) -> image::RgbImage {
    image::RgbImage::from_fn(area.width() as u32, area.height() as u32, |x, y| {
        let index =
            (area.top as usize + y as usize) * stride + (area.left as usize + x as usize) * 4;
        image::Rgb([pixels[index + 2], pixels[index + 1], pixels[index]])
    })
}

unsafe fn select_area(
    desktop: &Desktop,
    on_shown: impl FnOnce() -> Result<(), String>,
) -> Result<Option<Rect>, String> {
    static CLASS: OnceLock<Vec<u16>> = OnceLock::new();
    let class = CLASS.get_or_init(|| "KuroCatFrozenSelection\0".encode_utf16().collect());
    let instance = GetModuleHandleW(null());
    let definition = WNDCLASSW {
        lpfnWndProc: Some(picker_proc),
        hInstance: instance,
        lpszClassName: class.as_ptr(),
        hCursor: LoadCursorW(null_mut(), IDC_CROSS),
        ..std::mem::zeroed()
    };
    let error = || format!("无法打开截图选区（{}）", io::Error::last_os_error());
    if RegisterClassW(&definition) == 0
        && io::Error::last_os_error().raw_os_error()
            != Some(windows_sys::Win32::Foundation::ERROR_CLASS_ALREADY_EXISTS as i32)
    {
        return Err(error());
    }
    let mut point = POINT {
        x: desktop.bounds.left,
        y: desktop.bounds.top,
    };
    GetCursorPos(&mut point);
    let monitor = monitor_rect(desktop.bounds, point);
    let hint_w = 248 * desktop.dpi / 96;
    let hint_h = 36 * desktop.dpi / 96;
    let picker = Picker {
        desktop,
        dimmed: desktop
            .dimmed()
            .map_err(|error| format!("无法绘制截图遮罩（{error}）"))?,
        area: Cell::new(Rect::default()),
        drag: Cell::new(None),
        accepted: Cell::new(false),
        confirm: Cell::new(null_mut()),
        cancel: Cell::new(null_mut()),
        hint: Rect::at(
            (monitor.left + monitor.right - hint_w) / 2,
            monitor.top + hint_h / 2,
            hint_w,
            hint_h,
        ),
    };
    // The picker state and both bitmaps outlive the native window and its callbacks.
    let hwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
        class.as_ptr(),
        windows_sys::w!("区域截图"),
        WS_POPUP | WS_CLIPCHILDREN,
        desktop.bounds.left,
        desktop.bounds.top,
        desktop.bounds.width(),
        desktop.bounds.height(),
        null_mut(),
        null_mut(),
        instance,
        (&picker as *const Picker<'_>).cast(),
    );
    if hwnd.is_null() {
        return Err(error());
    }
    let window = PickerWindow(hwnd);
    for (id, caption, control) in [
        (1, windows_sys::w!("确认截图"), &picker.confirm),
        (2, windows_sys::w!("取消"), &picker.cancel),
    ] {
        let button = CreateWindowExW(
            0,
            windows_sys::w!("BUTTON"),
            caption,
            WS_CHILD | BS_PUSHBUTTON as u32,
            0,
            0,
            0,
            0,
            window.0,
            id as HMENU,
            instance,
            null(),
        );
        if button.is_null() {
            return Err(error());
        }
        SendMessageW(
            button,
            WM_SETFONT,
            GetStockObject(DEFAULT_GUI_FONT) as usize,
            0,
        );
        control.set(button);
    }
    if SetTimer(window.0, 1, 40, None) == 0 {
        return Err(error());
    }
    ShowWindow(window.0, SW_SHOW);
    SetForegroundWindow(window.0);
    on_shown()?;
    let mut message: MSG = std::mem::zeroed();
    while IsWindow(window.0) != 0 {
        match GetMessageW(&mut message, null_mut(), 0, 0) {
            -1 => return Err(error()),
            0 => return Ok(None),
            _ if message.message == WM_KEYDOWN && message.wParam == usize::from(VK_ESCAPE) => {
                picker.finish(window.0, false)
            }
            _ if message.message == WM_KEYDOWN && message.wParam == usize::from(VK_RETURN) => {
                picker.finish(window.0, true)
            }
            _ => {
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
    }
    Ok(picker.accepted.get().then(|| picker.area.get()))
}

pub(super) fn play_shutter(wav: &[u8]) {
    unsafe { PlaySoundA(wav.as_ptr(), null_mut(), SND_MEMORY | SND_NODEFAULT) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_repaint_only_exposes_the_strips_that_changed() {
        let old = Rect::at(40, 20, 500, 300);
        let next = Rect::at(44, 21, 500, 300);
        let changed: i32 = old
            .bands_excluding(next)
            .into_iter()
            .chain(next.bands_excluding(old))
            .filter(|rect| !rect.empty())
            .map(|rect| rect.width() * rect.height())
            .sum();
        let outline: i32 = old
            .bands_excluding(old.inset(1))
            .into_iter()
            .map(|rect| rect.width() * rect.height())
            .sum();
        assert_eq!(changed, 3392);
        assert_eq!(outline, 1596);
    }

    #[test]
    fn native_crop_reads_only_the_original_pixels_in_the_confirmed_area() {
        let pixels: Vec<_> = (0..4)
            .flat_map(|y| (0..6).flat_map(move |x| [45, y, x, 0]))
            .collect();
        let result = crop_bgrx(&pixels, 6 * 4, Rect::at(2, 1, 3, 2));
        assert_eq!(result.dimensions(), (3, 2));
        assert_eq!(result.get_pixel(0, 0).0, [2, 1, 45]);
        assert_eq!(result.get_pixel(2, 1).0, [4, 2, 45]);
    }
}
