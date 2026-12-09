use super::picker::Frame;
use std::ffi::c_void;
use std::io;
use std::mem::size_of;
use std::ptr::null_mut;
use tauri::{PhysicalPosition, PhysicalSize};
use windows_sys::Win32::Graphics::Dwm::DwmFlush;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Media::Audio::{PlaySoundA, SND_MEMORY, SND_NODEFAULT};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
};

pub(super) fn freeze_desktop() -> io::Result<Frame> {
    unsafe {
        let position = PhysicalPosition::new(
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
        );
        let width = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let height = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        if width <= 0 || height <= 0 {
            return Err(io::Error::other("找不到可截图的显示器"));
        }
        // Finish composing the desktop before we open the opaque selector.
        let _ = DwmFlush();
        let bytes = desktop_bitmap(position, width, height)?;
        Ok(Frame::new(
            position,
            PhysicalSize::new(width as u32, height as u32),
            bytes,
        ))
    }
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

fn desktop_bitmap(position: PhysicalPosition<i32>, width: i32, height: i32) -> io::Result<Vec<u8>> {
    const HEADER_SIZE: u32 = 54;
    let file_size = (width as u32)
        .checked_mul(height as u32)
        .and_then(|count| count.checked_mul(4))
        .and_then(|size| size.checked_add(HEADER_SIZE))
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
                width,
                height,
                bitmap.screen,
                position.x,
                position.y,
                SRCCOPY | CAPTUREBLT,
            ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        GdiFlush();
        let mut bytes = Vec::with_capacity(file_size as usize);
        // A top-down 32-bit BMP can go straight from the DIB to the WebView without PNG encoding.
        bytes.extend_from_slice(b"BM");
        bytes.extend_from_slice(&file_size.to_le_bytes());
        bytes.extend_from_slice(&[0; 4]);
        bytes.extend_from_slice(&HEADER_SIZE.to_le_bytes());
        bytes.extend_from_slice(&40u32.to_le_bytes());
        bytes.extend_from_slice(&width.to_le_bytes());
        bytes.extend_from_slice(&(-height).to_le_bytes());
        bytes.extend_from_slice(&[1, 0, 32, 0]);
        bytes.extend_from_slice(&[0; 24]);
        let length = (file_size - HEADER_SIZE) as usize;
        bytes.extend_from_slice(std::slice::from_raw_parts(bits.cast(), length));
        Ok(bytes)
    }
}

pub(super) fn play_shutter(wav: &[u8]) {
    // Synchronous on the capture worker so the PCM buffer lives until playback completes.
    unsafe { PlaySoundA(wav.as_ptr(), null_mut(), SND_MEMORY | SND_NODEFAULT) };
}
