use serde::{Deserialize, Serialize};
#[cfg(any(windows, target_os = "macos"))]
use std::path::Path;
#[cfg(target_os = "macos")]
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

const QIANYI_API_LATEST: &str = "https://qianyi.one/kurocat/releases/latest.json";
const REPO_API_LATEST: &str = "https://api.github.com/repos/qianyiai/kurocat/releases/latest";
const REPO_RELEASES_PAGE: &str = "https://github.com/qianyiai/kurocat/releases/latest";
const PET_RELEASES_API: &str = "https://api.github.com/repos/keyu98/kurocat/releases?per_page=30";
const DUO_UPDATE_MANIFEST: &str =
    "https://github.com/keyu98/kurocat/releases/latest/download/TudouFacai-update.json";
const HACHIWARE_UPDATE_MANIFEST: &str =
    "https://github.com/keyu98/kurocat/releases/download/hachiware-updates/KuroCatHachiware-update.json";
const PET_RELEASE_TAG_URL: &str = "https://github.com/keyu98/kurocat/releases/tag/";
const PET_DOWNLOAD_URL: &str = "https://github.com/keyu98/kurocat/releases/download/";

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const ENABLED: bool = !crate::config::SINGLE_CAT || crate::config::HACHIWARE_ONLY;

struct ReleaseChannel {
    tag_suffix: &'static str,
    asset_prefix: &'static str,
    product_name: &'static str,
    #[cfg(target_os = "macos")]
    bundle_id: &'static str,
    manifest_url: Option<&'static str>,
}

const DUO_CHANNEL: ReleaseChannel = ReleaseChannel {
    tag_suffix: "-duo",
    asset_prefix: "TudouFacai",
    product_name: "土豆和发财",
    #[cfg(target_os = "macos")]
    bundle_id: "com.kurocat.duo",
    manifest_url: Some(DUO_UPDATE_MANIFEST),
};

const HACHIWARE_CHANNEL: ReleaseChannel = ReleaseChannel {
    tag_suffix: "-hachiware",
    asset_prefix: "KuroCatHachiware",
    product_name: "KuroCat 小八版",
    #[cfg(target_os = "macos")]
    bundle_id: "com.kurocat.hachiware",
    manifest_url: Some(HACHIWARE_UPDATE_MANIFEST),
};

fn release_channel() -> Option<&'static ReleaseChannel> {
    if crate::config::HACHIWARE_ONLY {
        Some(&HACHIWARE_CHANNEL)
    } else if crate::config::DUO_EDITION {
        Some(&DUO_CHANNEL)
    } else {
        None
    }
}

static LATEST_UPDATE_CACHE: OnceLock<Mutex<Option<UpdateInfo>>> = OnceLock::new();
// Held during checks and installation. A successful replacement keeps updates locked until exit.
static UPDATE_OPERATION: Mutex<bool> = Mutex::new(false);

pub fn get_cached_update_info() -> Option<UpdateInfo> {
    LATEST_UPDATE_CACHE
        .get_or_init(|| Mutex::new(None))
        .lock()
        .ok()
        .and_then(|guard| guard.clone())
}

fn store_cached_update_info(info: &UpdateInfo) {
    if let Ok(mut guard) = LATEST_UPDATE_CACHE.get_or_init(|| Mutex::new(None)).lock() {
        *guard = Some(info.clone());
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub asset_name: Option<String>,
    pub download_url: Option<String>,
    pub asset_sha256: Option<String>,
    pub asset_size: Option<u64>,
    pub install_kind: String,
    pub notes_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub stage: String,
    pub message: String,
    pub info: Option<UpdateInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub downloaded_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_bytes: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    tag_name: String,
    html_url: Option<String>,
    body: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Debug, Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    size: Option<u64>,
    digest: Option<String>,
}

pub fn parse_semver(raw: &str) -> (u64, u64, u64) {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let main = clean.split('-').next().unwrap_or(clean);
    let mut parts = main.split('.');
    let major = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    (major, minor, patch)
}

pub fn is_newer_version(latest: &str, current: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

fn extract_sha256(digest: &Option<String>) -> Option<String> {
    let raw = digest.as_deref()?.trim();
    let hex = raw.strip_prefix("sha256:").unwrap_or(raw).trim().to_ascii_lowercase();
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex)
    } else {
        None
    }
}

fn detect_install_kind() -> &'static str {
    if release_channel().is_some() && cfg!(windows) {
        return "windows-portable";
    }
    #[cfg(all(windows, feature = "win7"))]
    {
        return "windows-win7";
    }
    #[cfg(all(windows, not(feature = "win7")))]
    {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                if dir.join("uninstall.exe").exists() {
                    return "windows-nsis";
                }
            }
        }
        return "windows-portable";
    }
    #[cfg(target_os = "macos")]
    {
        return "macos-app";
    }
    #[cfg(target_os = "linux")]
    {
        if cfg!(target_arch = "aarch64") {
            return "linux-deb-arm64";
        }
        return "linux-deb-amd64";
    }
    #[cfg(all(not(windows), not(target_os = "macos"), not(target_os = "linux")))]
    {
        return "manual";
    }
}

fn select_asset<'a>(assets: &'a [GhAsset], install_kind: &str) -> Option<&'a GhAsset> {
    let want_108 = cfg!(feature = "layout-108");
    match install_kind {
        "windows-nsis" => assets
            .iter()
            .find(|a| {
                let n = a.name.to_ascii_lowercase();
                n.ends_with("-setup.exe") && n.contains("x64") && (n.contains("108key") == want_108)
            })
            .or_else(|| {
                assets.iter().find(|a| {
                    let n = a.name.to_ascii_lowercase();
                    n.ends_with("-setup.exe") && n.contains("x64")
                })
            })
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with("-windows-x64.exe"))
            }),
        "windows-portable" => assets
            .iter()
            .find(|a| {
                let n = a.name.to_ascii_lowercase();
                n.ends_with("-windows-x64.exe") && (n.contains("108key") == want_108)
            })
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with("-windows-x64.exe"))
            })
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with("-setup.exe"))
            }),
        "windows-win7" => assets.iter().find(|a| {
            let n = a.name.to_ascii_lowercase();
            n.contains("win7") && n.ends_with(".zip")
        }),
        "macos-app" => assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with("-macos-universal.app.tar.gz"))
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with("-macos-universal.dmg"))
            }),
        "linux-deb-arm64" => assets
            .iter()
            .find(|a| {
                let n = a.name.to_ascii_lowercase();
                n.ends_with(".deb") && (n.contains("arm64") || n.contains("aarch64"))
            })
            .or_else(|| {
                assets.iter().find(|a| {
                    let n = a.name.to_ascii_lowercase();
                    n.ends_with(".appimage") && (n.contains("arm64") || n.contains("aarch64"))
                })
            }),
        "linux-deb-amd64" => assets
            .iter()
            .find(|a| {
                let n = a.name.to_ascii_lowercase();
                n.ends_with(".deb") && (n.contains("amd64") || n.contains("x86_64"))
            })
            .or_else(|| {
                assets.iter().find(|a| {
                    let n = a.name.to_ascii_lowercase();
                    n.ends_with(".appimage") && (n.contains("amd64") || n.contains("x86_64"))
                })
            }),
        _ => None,
    }
}

fn summarize_notes(body: Option<&str>) -> String {
    let Some(raw) = body else {
        return String::new();
    };
    raw.lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .take(3)
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(180)
        .collect()
}

fn edition_version<'a>(tag: &'a str, tag_suffix: &str) -> Option<(&'a str, (u64, u64, u64))> {
    let version = tag.strip_prefix('v')?.strip_suffix(tag_suffix)?;
    let (major, minor, patch) = parse_semver(version);
    (version == format!("{major}.{minor}.{patch}")).then_some((version, (major, minor, patch)))
}

fn edition_update_info(
    channel: &ReleaseChannel,
    releases: &[GhRelease],
    current: &str,
    install_kind: &str,
) -> Result<UpdateInfo, String> {
    let (release, version, _) = releases
        .iter()
        .filter(|release| !release.draft && !release.prerelease)
        .filter_map(|release| {
            let (version, order) = edition_version(&release.tag_name, channel.tag_suffix)?;
            Some((release, version, order))
        })
        .max_by_key(|(_, _, order)| *order)
        .ok_or_else(|| format!("未找到{}的正式发布版本", channel.product_name))?;

    let prefix = channel.asset_prefix;
    let asset_name = match install_kind {
        "windows-portable" if cfg!(target_arch = "x86_64") => {
            Some(format!("{prefix}-Windows-x64-v{version}.exe"))
        }
        "macos-app" => Some(format!("{prefix}-macOS-universal-v{version}.app.tar.gz")),
        _ => None,
    };
    let verified_asset = asset_name.and_then(|name| {
        let url = format!("{PET_DOWNLOAD_URL}{}/{name}", release.tag_name);
        let asset = release
            .assets
            .iter()
            .find(|asset| asset.name == name && asset.browser_download_url == url)?;
        Some((asset, extract_sha256(&asset.digest)?))
    });
    Ok(UpdateInfo {
        current_version: current.to_string(),
        latest_version: version.to_string(),
        has_update: is_newer_version(version, current),
        release_url: format!("{PET_RELEASE_TAG_URL}{}", release.tag_name),
        asset_name: verified_asset.as_ref().map(|(asset, _)| asset.name.clone()),
        download_url: verified_asset
            .as_ref()
            .map(|(asset, _)| asset.browser_download_url.clone()),
        asset_sha256: verified_asset.as_ref().map(|(_, digest)| digest.clone()),
        asset_size: verified_asset.and_then(|(asset, _)| asset.size),
        install_kind: install_kind.to_string(),
        notes_summary: summarize_notes(release.body.as_deref()),
    })
}

#[cfg(any(windows, test))]
fn parse_http_url(url: &str) -> Result<(bool, String, u16, String), String> {
    let (is_https, rest) = if let Some(r) = url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = url.strip_prefix("http://") {
        (false, r)
    } else {
        return Err(format!("不支持的更新地址协议: {}", url));
    };

    let (authority, path_and_query) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    if authority.is_empty() {
        return Err("更新地址缺少主机名".to_string());
    }

    let default_port = if is_https { 443 } else { 80 };
    let (host, port) = if let Some(colon) = authority.rfind(':') {
        let port_str = &authority[colon + 1..];
        if let Ok(p) = port_str.parse::<u16>() {
            (&authority[..colon], p)
        } else {
            (authority, default_port)
        }
    } else {
        (authority, default_port)
    };

    Ok((
        is_https,
        host.to_string(),
        port,
        path_and_query.to_string(),
    ))
}

/// Compact pure-Rust FIPS 180-4 SHA-256 hasher (zero external crate overhead, zero PowerShell).
struct Sha256 {
    state: [u32; 8],
    buf: [u8; 64],
    buf_len: usize,
    total_bytes: u64,
}

impl Sha256 {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];

    fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
            ],
            buf: [0u8; 64],
            buf_len: 0,
            total_bytes: 0,
        }
    }

    fn compress(state: &mut [u32; 8], block: &[u8; 64]) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                block[i * 4],
                block[i * 4 + 1],
                block[i * 4 + 2],
                block[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(Self::K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    fn update(&mut self, mut data: &[u8]) {
        self.total_bytes = self.total_bytes.wrapping_add(data.len() as u64);
        if self.buf_len > 0 {
            let take = (64 - self.buf_len).min(data.len());
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            data = &data[take..];
            if self.buf_len == 64 {
                let block = self.buf;
                Self::compress(&mut self.state, &block);
                self.buf_len = 0;
            }
        }
        while data.len() >= 64 {
            let mut block = [0u8; 64];
            block.copy_from_slice(&data[..64]);
            Self::compress(&mut self.state, &block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buf[..data.len()].copy_from_slice(data);
            self.buf_len = data.len();
        }
    }

    fn finish_hex(mut self) -> String {
        let bit_len = self.total_bytes.wrapping_mul(8);
        self.buf[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            self.buf[self.buf_len..64].fill(0);
            let block = self.buf;
            Self::compress(&mut self.state, &block);
            self.buf_len = 0;
        }
        self.buf[self.buf_len..56].fill(0);
        self.buf[56..64].copy_from_slice(&bit_len.to_be_bytes());
        let block = self.buf;
        Self::compress(&mut self.state, &block);

        let mut out = String::with_capacity(64);
        for word in self.state {
            use std::fmt::Write;
            let _ = write!(&mut out, "{:08x}", word);
        }
        out
    }
}

pub(crate) fn sha256_hex(bytes: &[u8]) -> String {
    let mut hash = Sha256::new();
    hash.update(bytes);
    hash.finish_hex()
}

pub(crate) fn fetch_bounded_https(url: &str, limit: usize) -> Result<Vec<u8>, String> {
    fetch_bounded_https_with_progress(url, limit, |_| {})
}

#[cfg(windows)]
pub(crate) fn fetch_bounded_https_with_progress(
    url: &str,
    limit: usize,
    mut on_chunk: impl FnMut(usize),
) -> Result<Vec<u8>, String> {
    if !url.starts_with("https://") {
        return Err("装扮下载需要 HTTPS".into());
    }
    let mut bytes = Vec::new();
    winhttp_client::get_stream(url, "KuroCat", None, 15_000, |chunk| {
        if chunk.len() > limit - bytes.len() {
            return Err("下载的装扮文件过大".into());
        }
        bytes.extend_from_slice(chunk);
        on_chunk(chunk.len());
        Ok(())
    })?;
    Ok(bytes)
}

#[cfg(not(windows))]
pub(crate) fn fetch_bounded_https_with_progress(
    url: &str,
    limit: usize,
    mut on_chunk: impl FnMut(usize),
) -> Result<Vec<u8>, String> {
    use std::io::Read;
    use std::process::{Command, Stdio};

    let binary = if cfg!(target_os = "macos") { "/usr/bin/curl" } else { "curl" };
    let mut download = Command::new(binary)
        .args(["-q", "-fsS", "--proto", "=https", "--connect-timeout", "8", "--max-time", "20",
            "--max-filesize", &limit.to_string(), "--", url])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("无法启动装扮下载：{e}"))?;
    let mut bytes = Vec::new();
    let read = (|| -> std::io::Result<()> {
        let mut stdout = download.stdout.take().expect("piped stdout");
        let mut chunk = [0u8; 16 * 1024];
        loop {
            let count = stdout.read(&mut chunk)?;
            if count == 0 {
                break;
            }
            if count > limit - bytes.len() {
                bytes.resize(limit + 1, 0);
                break;
            }
            bytes.extend_from_slice(&chunk[..count]);
            on_chunk(count);
        }
        Ok(())
    })();
    if read.is_err() || bytes.len() > limit {
        let _ = download.kill();
    }
    let status = download.wait().map_err(|e| e.to_string())?;
    if bytes.len() > limit {
        return Err("下载的装扮文件过大".into());
    }
    if !status.success() || read.is_err() || bytes.is_empty() {
        return Err("无法下载装扮文件，请检查网络后重试".into());
    }
    Ok(bytes)
}

#[cfg(windows)]
mod winhttp_client {
    use super::parse_http_url;
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::GetLastError;
    use windows_sys::Win32::Networking::WinHttp::{
        WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest,
        WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse,
        WinHttpSendRequest, WinHttpSetOption, WinHttpSetTimeouts,
        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_FLAG_SECURE,
        WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2, WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3,
        WINHTTP_OPTION_SECURE_PROTOCOLS, WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
    };

    struct Handle(*mut c_void);

    impl Drop for Handle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    let _ = WinHttpCloseHandle(self.0);
                }
            }
        }
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Performs a native WinHTTP GET request (no PowerShell / curl child process),
    /// streaming response chunks into `on_chunk`. Supports Win7 SP1 through Win11
    /// and honors system / PAC proxies automatically.
    pub fn get_stream(
        url: &str,
        user_agent: &str,
        extra_headers: Option<&str>,
        receive_timeout_ms: i32,
        mut on_chunk: impl FnMut(&[u8]) -> Result<(), String>,
    ) -> Result<(), String> {
        let (is_https, host, port, path) = parse_http_url(url)?;
        let ua_w = to_wide(user_agent);

        // Win8.1/10/11: AUTOMATIC_PROXY reads user IE/system proxy & PAC automatically.
        // Win7 SP1 fallback: DEFAULT_PROXY.
        let session_raw = unsafe {
            let h = WinHttpOpen(
                ua_w.as_ptr(),
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                null(),
                null(),
                0,
            );
            if !h.is_null() {
                h
            } else {
                WinHttpOpen(
                    ua_w.as_ptr(),
                    WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                    null(),
                    null(),
                    0,
                )
            }
        };
        if session_raw.is_null() {
            let err = unsafe { GetLastError() };
            return Err(format!("初始化 WinHTTP 会话失败 (错误码 {})", err));
        }
        let session = Handle(session_raw);

        unsafe {
            let _ = WinHttpSetTimeouts(session.0, 15_000, 15_000, 30_000, receive_timeout_ms);
            let mut protocols =
                WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2 | WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3;
            if WinHttpSetOption(
                session.0,
                WINHTTP_OPTION_SECURE_PROTOCOLS,
                &protocols as *const u32 as *const c_void,
                std::mem::size_of::<u32>() as u32,
            ) == 0
            {
                protocols = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
                let _ = WinHttpSetOption(
                    session.0,
                    WINHTTP_OPTION_SECURE_PROTOCOLS,
                    &protocols as *const u32 as *const c_void,
                    std::mem::size_of::<u32>() as u32,
                );
            }
        }

        let host_w = to_wide(&host);
        let connect_raw = unsafe { WinHttpConnect(session.0, host_w.as_ptr(), port, 0) };
        if connect_raw.is_null() {
            let err = unsafe { GetLastError() };
            return Err(format!("连接更新服务器失败 (错误码 {})", err));
        }
        let connect = Handle(connect_raw);

        let verb_w = to_wide("GET");
        let path_w = to_wide(&path);
        let flags = if is_https { WINHTTP_FLAG_SECURE } else { 0 };
        let req_raw = unsafe {
            WinHttpOpenRequest(
                connect.0,
                verb_w.as_ptr(),
                path_w.as_ptr(),
                null(),
                null(),
                null(),
                flags,
            )
        };
        if req_raw.is_null() {
            let err = unsafe { GetLastError() };
            return Err(format!("创建更新请求失败 (错误码 {})", err));
        }
        let request = Handle(req_raw);

        let headers_w = extra_headers.map(to_wide);
        let (hdr_ptr, hdr_len) = match &headers_w {
            Some(buf) => (buf.as_ptr(), (buf.len().saturating_sub(1)) as u32),
            None => (null(), 0),
        };

        let sent = unsafe {
            WinHttpSendRequest(request.0, hdr_ptr, hdr_len, null(), 0, 0, 0)
        };
        if sent == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!("连接 GitHub 检查更新失败，请检查网络或代理 (错误码 {})", err));
        }

        let received = unsafe { WinHttpReceiveResponse(request.0, null_mut()) };
        if received == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!("等待 GitHub 响应失败，请检查网络或代理 (错误码 {})", err));
        }

        let mut status_code: u32 = 0;
        let mut status_size = std::mem::size_of::<u32>() as u32;
        let got_status = unsafe {
            WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                null(),
                &mut status_code as *mut u32 as *mut c_void,
                &mut status_size,
                null_mut(),
            )
        };
        if got_status == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!("读取 HTTP 状态码失败 (错误码 {})", err));
        }
        if !(200..=299).contains(&status_code) {
            return Err(format!("服务器返回 HTTP {}", status_code));
        }

        let mut buf = vec![0u8; 32 * 1024];
        loop {
            let mut available: u32 = 0;
            if unsafe { WinHttpQueryDataAvailable(request.0, &mut available) } == 0 {
                let err = unsafe { GetLastError() };
                return Err(format!("读取网络数据流失败 (错误码 {})", err));
            }
            if available == 0 {
                break;
            }
            let mut remaining = available as usize;
            while remaining > 0 {
                let to_read = remaining.min(buf.len()) as u32;
                let mut bytes_read: u32 = 0;
                if unsafe {
                    WinHttpReadData(
                        request.0,
                        buf.as_mut_ptr() as *mut c_void,
                        to_read,
                        &mut bytes_read,
                    )
                } == 0
                {
                    let err = unsafe { GetLastError() };
                    return Err(format!("读取响应内容失败 (错误码 {})", err));
                }
                if bytes_read == 0 {
                    break;
                }
                on_chunk(&buf[..bytes_read as usize])?;
                remaining = remaining.saturating_sub(bytes_read as usize);
            }
        }

        Ok(())
    }
}

#[cfg(windows)]
fn fetch_json_from_url(url: &str, accept: Option<&str>, timeout_ms: i32) -> Result<String, String> {
    let ua = format!("KuroCat/{}", CURRENT_VERSION);
    let mut body = Vec::with_capacity(8192);
    winhttp_client::get_stream(url, &ua, accept, timeout_ms, |chunk| {
        if body.len() + chunk.len() > 2 * 1024 * 1024 {
            return Err("更新接口响应过大".to_string());
        }
        body.extend_from_slice(chunk);
        Ok(())
    })?;

    let text = String::from_utf8_lossy(&body).trim().to_string();
    if text.is_empty() {
        return Err("更新接口返回空响应".to_string());
    }
    Ok(text)
}

#[cfg(windows)]
fn fetch_latest_release_json() -> Result<String, String> {
    // Primary: fast domestic CDN mirror (no proxy needed, zero GitHub API rate limit)
    if let Ok(text) = fetch_json_from_url(QIANYI_API_LATEST, Some("Accept: application/json\r\n"), 8_000) {
        if serde_json::from_str::<GhRelease>(&text).is_ok() {
            return Ok(text);
        }
    }
    // Fallback: official GitHub Releases API
    fetch_json_from_url(
        REPO_API_LATEST,
        Some("Accept: application/vnd.github+json\r\n"),
        20_000,
    )
}

#[cfg(windows)]
fn fetch_pet_releases_json() -> Result<String, String> {
    fetch_json_from_url(
        PET_RELEASES_API,
        Some("Accept: application/vnd.github+json\r\n"),
        20_000,
    )
}

#[cfg(windows)]
fn fetch_pet_manifest_json(url: &str) -> Result<String, String> {
    fetch_json_from_url(
        url,
        Some("Accept: application/json\r\n"),
        20_000,
    )
}

#[cfg(not(windows))]
fn fetch_json_from_url(url: &str, accept: &str, connect_secs: &str, max_secs: &str) -> Result<String, String> {
    use std::process::Command;

    let curl_bin = if cfg!(target_os = "macos") {
        "/usr/bin/curl"
    } else {
        "curl"
    };
    let output = Command::new(curl_bin)
        .args([
            "-fsSL",
            "--connect-timeout",
            connect_secs,
            "--max-time",
            max_secs,
            "-H",
            &format!("User-Agent: KuroCat/{}", CURRENT_VERSION),
            "-H",
            accept,
            url,
        ])
        .output()
        .map_err(|e| format!("无法调用 curl 检查更新: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "连接更新服务器失败，请检查网络或代理".to_string()
        } else {
            format!("检查更新失败: {}", stderr)
        });
    }

    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        return Err("更新接口返回空响应".to_string());
    }
    Ok(text)
}

#[cfg(not(windows))]
fn fetch_latest_release_json() -> Result<String, String> {
    // Primary: fast domestic CDN mirror (no proxy needed, zero GitHub API rate limit)
    if let Ok(text) = fetch_json_from_url(QIANYI_API_LATEST, "Accept: application/json", "5", "9") {
        if serde_json::from_str::<GhRelease>(&text).is_ok() {
            return Ok(text);
        }
    }
    // Fallback: official GitHub Releases API
    fetch_json_from_url(REPO_API_LATEST, "Accept: application/vnd.github+json", "10", "20")
}

#[cfg(not(windows))]
fn fetch_pet_releases_json() -> Result<String, String> {
    fetch_json_from_url(
        PET_RELEASES_API,
        "Accept: application/vnd.github+json",
        "10",
        "20",
    )
}

#[cfg(not(windows))]
fn fetch_pet_manifest_json(url: &str) -> Result<String, String> {
    fetch_json_from_url(url, "Accept: application/json", "10", "20")
}

fn fetch_edition_update(channel: &ReleaseChannel, install_kind: &str) -> Result<UpdateInfo, String> {
    edition_update_from_sources(
        channel,
        CURRENT_VERSION,
        install_kind,
        fetch_pet_releases_json,
        fetch_pet_manifest_json,
    )
}

fn edition_update_from_sources(
    channel: &ReleaseChannel,
    current: &str,
    install_kind: &str,
    fetch_releases: impl FnOnce() -> Result<String, String>,
    fetch_manifest: impl FnOnce(&str) -> Result<String, String>,
) -> Result<UpdateInfo, String> {
    let parse_error = |e| format!("解析{}发布信息失败: {e}", channel.product_name);
    let releases = fetch_releases()
        .and_then(|json| serde_json::from_str::<Vec<GhRelease>>(&json).map_err(parse_error))
        .and_then(|releases| edition_update_info(channel, &releases, current, install_kind));
    match releases {
        Ok(info) => Ok(info),
        Err(api_error) => {
            // The release asset also works when the public GitHub API is rate-limited.
            let Some(url) = channel.manifest_url else { return Err(api_error) };
            let manifest = fetch_manifest(url).map_err(|_| api_error)?;
            let release: GhRelease = serde_json::from_str(&manifest).map_err(parse_error)?;
            edition_update_info(channel, &[release], current, install_kind)
        }
    }
}

pub fn check_latest_update() -> Result<UpdateInfo, String> {
    let operation = UPDATE_OPERATION
        .lock()
        .map_err(|_| "更新任务异常".to_string())?;
    if *operation {
        return Err("正在安装更新".to_string());
    }

    if let Some(channel) = release_channel() {
        let info = fetch_edition_update(channel, detect_install_kind())?;
        store_cached_update_info(&info);
        return Ok(info);
    }

    let raw_json = fetch_latest_release_json()?;
    let rel: GhRelease = serde_json::from_str(&raw_json)
        .map_err(|e| format!("解析最新版本信息失败: {}", e))?;

    let latest_clean = rel
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let has_update = is_newer_version(&latest_clean, CURRENT_VERSION);
    let install_kind = detect_install_kind();
    let asset = select_asset(&rel.assets, install_kind);

    let info = UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest_clean,
        has_update,
        release_url: rel
            .html_url
            .unwrap_or_else(|| REPO_RELEASES_PAGE.to_string()),
        asset_name: asset.map(|a| a.name.clone()),
        download_url: asset.map(|a| a.browser_download_url.clone()),
        asset_sha256: asset.and_then(|a| extract_sha256(&a.digest)),
        asset_size: asset.and_then(|a| a.size),
        install_kind: install_kind.to_string(),
        notes_summary: summarize_notes(rel.body.as_deref()),
    };
    store_cached_update_info(&info);
    Ok(info)
}

fn emit_progress(app: &AppHandle, stage: &str, message: impl Into<String>, info: Option<UpdateInfo>) {
    let _ = app.emit(
        "kuro-update-status",
        UpdateProgressEvent {
            stage: stage.to_string(),
            message: message.into(),
            info,
            downloaded_bytes: None,
            total_bytes: None,
        },
    );
}

pub(crate) fn download_percent(downloaded: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|&value| value > 0)?;
    Some(((downloaded.min(total) as u128 * 100) / total as u128) as u8)
}

pub(crate) struct ProgressThrottle {
    last_emit: Option<std::time::Instant>,
    min_interval: std::time::Duration,
}

impl ProgressThrottle {
    pub(crate) fn new(min_interval: std::time::Duration) -> Self {
        Self { last_emit: None, min_interval }
    }

    pub(crate) fn should_emit(&mut self, downloaded: u64, total: Option<u64>) -> bool {
        let finished = total.is_some_and(|value| value > 0 && downloaded >= value);
        if !finished && self.last_emit.is_some_and(|at| at.elapsed() < self.min_interval) {
            return false;
        }
        self.last_emit = Some(std::time::Instant::now());
        true
    }
}

fn emit_update_download_progress(app: &AppHandle, info: &UpdateInfo, downloaded: u64, throttle: &mut ProgressThrottle) {
    let total = info.asset_size.filter(|&size| size > 0);
    if !throttle.should_emit(downloaded, total) {
        return;
    }
    let message = match download_percent(downloaded, total) {
        Some(percent) => format!("正在下载 v{} ({}%)", info.latest_version, percent),
        None => format!("正在下载 v{}...", info.latest_version),
    };
    let _ = app.emit(
        "kuro-update-status",
        UpdateProgressEvent {
            stage: "downloading".to_string(),
            message,
            info: Some(info.clone()),
            downloaded_bytes: Some(downloaded),
            total_bytes: total,
        },
    );
}

pub fn open_release_page() {
    let fallback = if release_channel().is_some() {
        "https://github.com/keyu98/kurocat/releases"
    } else {
        REPO_RELEASES_PAGE
    };
    let info = get_cached_update_info();
    open_url_in_browser(info.as_ref().map_or(fallback, |info| &info.release_url));
}

pub const HACHIWARE_RELEASE_PAGE: &str = "https://kyle-z.com/chiikawa-hachiware/";

pub fn open_hachiware_release_page() {
    open_url_in_browser(HACHIWARE_RELEASE_PAGE);
}

pub fn open_url_in_browser(url: &str) {
    #[cfg(windows)]
    {
        use std::ptr::{null, null_mut};
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let op: Vec<u16> = "open\0".encode_utf16().collect();
        let target: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            ShellExecuteW(
                null_mut(),
                op.as_ptr(),
                target.as_ptr(),
                null(),
                null(),
                SW_SHOWNORMAL,
            );
        }
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("/usr/bin/open").arg(url).spawn();
    }
    #[cfg(target_os = "linux")]
    {
        let _ = std::process::Command::new("xdg-open").arg(url).spawn();
    }
}

#[cfg(windows)]
fn download_and_verify_windows(
    app: &AppHandle,
    info: &UpdateInfo,
    url: &str,
    dest: &Path,
) -> Result<(), String> {
    use std::io::Write;

    let part_path = dest.with_extension("part");
    let _ = std::fs::remove_file(&part_path);
    let mut file = std::fs::File::create(&part_path)
        .map_err(|e| format!("无法创建下载临时文件: {}", e))?;

    let ua = format!("KuroCat/{}", CURRENT_VERSION);
    let mut hasher = Sha256::new();
    let mut total_bytes: u64 = 0;
    let mut throttle = ProgressThrottle::new(std::time::Duration::from_millis(100));
    emit_update_download_progress(app, info, 0, &mut throttle);

    let download_res = winhttp_client::get_stream(url, &ua, None, 180_000, |chunk| {
        file.write_all(chunk)
            .map_err(|e| format!("写入安装包失败: {}", e))?;
        hasher.update(chunk);
        total_bytes += chunk.len() as u64;
        emit_update_download_progress(app, info, total_bytes, &mut throttle);
        Ok(())
    });

    drop(file);
    if let Err(err) = download_res {
        let _ = std::fs::remove_file(&part_path);
        return Err(err);
    }

    if total_bytes < 500_000 {
        let _ = std::fs::remove_file(&part_path);
        return Err("下载文件不完整".to_string());
    }

    if let Some(expected) = info.asset_sha256.as_deref() {
        let expected_clean = expected.trim().to_ascii_lowercase();
        if !expected_clean.is_empty() {
            let actual = hasher.finish_hex();
            if actual != expected_clean {
                let _ = std::fs::remove_file(&part_path);
                return Err(format!("SHA-256 校验失败: {}", actual));
            }
        }
    }

    let _ = std::fs::remove_file(dest);
    std::fs::rename(&part_path, dest).map_err(|e| {
        let _ = std::fs::remove_file(&part_path);
        format!("保存安装包失败: {}", e)
    })?;
    Ok(())
}

#[cfg(windows)]
fn install_windows_update(app: &AppHandle, info: &UpdateInfo) -> Result<bool, String> {
    use std::process::Command;

    if info.install_kind == "windows-win7"
        || info
            .asset_name
            .as_deref()
            .map(|n| n.to_ascii_lowercase().ends_with(".zip"))
            .unwrap_or(false)
    {
        let target_url = info.download_url.as_deref().unwrap_or(&info.release_url);
        open_url_in_browser(target_url);
        emit_progress(
            app,
            "opened",
            format!(
                "已在浏览器打开 v{} Win7 兼容整合包下载页",
                info.latest_version
            ),
            Some(info.clone()),
        );
        return Ok(false);
    }

    let url = info
        .download_url
        .as_deref()
        .ok_or_else(|| "未找到匹配的 Windows 更新包".to_string())?;
    let asset_name = info
        .asset_name
        .as_deref()
        .unwrap_or("KuroCat-update.exe");

    let is_setup_installer = asset_name.to_ascii_lowercase().ends_with("-setup.exe");
    let temp_dir = if is_setup_installer {
        std::env::temp_dir().join("kurocat-updates")
    } else {
        std::env::temp_dir().join(format!("kurocat-updates-{}", std::process::id()))
    };
    std::fs::create_dir_all(&temp_dir).map_err(|e| format!("无法创建下载目录: {e}"))?;
    let safe_name = asset_name.replace(['\\', '/', ':', '*', '?', '"', '<', '>', '|'], "_");
    let target_file = temp_dir.join(safe_name);

    if let Err(error) = download_and_verify_windows(app, info, url, &target_file)
    {
        let _ = std::fs::remove_dir(&temp_dir);
        return Err(error);
    }

    emit_progress(
        app,
        "installing",
        format!("校验通过，正在安装 v{} 并重启...", info.latest_version),
        Some(info.clone()),
    );

    if is_setup_installer {
        // Launch Tauri NSIS installer in passive auto-relaunch update mode (/P /R /UPDATE)
        Command::new(&target_file)
            .args(["/P", "/R", "/UPDATE"])
            .spawn()
            .map_err(|e| format!("启动安装程序失败: {}", e))?;
    } else {
        let result = replace_windows_portable(&target_file);
        let _ = std::fs::remove_file(&target_file);
        let _ = std::fs::remove_dir(&temp_dir);
        result?;
    }

    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(450));
        app_clone.exit(0);
    });

    Ok(true)
}

#[cfg(windows)]
fn replace_windows_portable(download: &Path) -> Result<(), String> {
    use std::{fs, process::Command};

    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let pid = std::process::id();
    let staged_exe = current_exe.with_extension(format!("exe.{pid}.new"));
    let old_exe = current_exe.with_extension(format!("exe.{pid}.old"));
    let result = (|| {
        fs::copy(download, &staged_exe).map_err(|e| format!("暂存新版本程序失败: {e}"))?;
        fs::rename(&current_exe, &old_exe).map_err(|e| format!("备份旧版本程序失败: {e}"))?;

        let launch = (|| {
            fs::rename(&staged_exe, &current_exe)
                .map_err(|e| format!("替换新版本程序失败: {e}"))?;
            Command::new(&current_exe)
                .arg("--wait-pid")
                .arg(pid.to_string())
                .arg("--cleanup-old-exe")
                .arg(&old_exe)
                .spawn()
                .map_err(|e| format!("启动新版本程序失败: {e}"))?;
            Ok(())
        })();
        if let Err(error) = launch {
            fs::rename(&old_exe, &current_exe)
                .map_err(|e| format!("{error}，恢复旧版本失败: {e}"))?;
            return Err(error);
        }
        Ok(())
    })();
    let _ = fs::remove_file(&staged_exe);
    result
}

#[cfg(target_os = "macos")]
fn find_current_macos_app_bundle() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    exe.ancestors()
        .find(|path| path.extension().and_then(|s| s.to_str()) == Some("app"))
        .map(Path::to_path_buf)
}

#[cfg(target_os = "macos")]
fn verify_edition_macos_bundle(bundle: &Path, bundle_id: &str, version: &str) -> Result<(), String> {
    use std::process::Command;

    let plist = bundle.join("Contents/Info.plist");
    for (key, expected) in [
        ("CFBundleIdentifier", bundle_id),
        ("CFBundleShortVersionString", version),
    ] {
        let output = Command::new("/usr/libexec/PlistBuddy")
            .args(["-c", &format!("Print :{key}")])
            .arg(&plist)
            .output()
            .map_err(|e| format!("无法读取更新包信息: {e}"))?;
        if !output.status.success() || String::from_utf8_lossy(&output.stdout).trim() != expected {
            return Err(format!("macOS 更新包的 {key} 不匹配"));
        }
    }

    let output = Command::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict"])
        .arg(bundle)
        .output()
        .map_err(|e| format!("无法校验 macOS 应用签名: {e}"))?;
    if !output.status.success() {
        return Err("macOS 应用签名校验失败".to_string());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn install_macos_update(app: &AppHandle, info: &UpdateInfo) -> Result<bool, String> {
    use std::process::Command;

    let url = info
        .download_url
        .as_deref()
        .ok_or_else(|| "未找到匹配的 macOS 更新包".to_string())?;
    if !info
        .asset_name
        .as_deref()
        .is_some_and(|name| name.ends_with(".tar.gz"))
    {
        open_url_in_browser(url);
        emit_progress(
            app,
            "opened",
            "已在浏览器打开 macOS 安装包",
            Some(info.clone()),
        );
        return Ok(false);
    }

    let app_bundle = find_current_macos_app_bundle()
        .ok_or_else(|| "请从已安装的 macOS App 中启动更新".to_string())?;
    let parent = app_bundle
        .parent()
        .ok_or_else(|| "无法定位应用安装目录".to_string())?;
    // Stage on the same volume as the running app so both replacements are renames.
    let work_dir = Command::new("/usr/bin/mktemp")
        .arg("-d")
        .arg(parent.join(".kurocat-update.XXXXXXXX"))
        .output()
        .map_err(|e| format!("无法创建更新目录: {e}"))?;
    if !work_dir.status.success() {
        return Err("应用安装目录不可写，请将 App 拷贝到可写目录后重试".to_string());
    }
    let temp_dir = PathBuf::from(String::from_utf8_lossy(&work_dir.stdout).trim_end_matches('\n'));
    let result = stage_macos_update(app, info, url, &app_bundle, &temp_dir);
    if result.is_err() {
        let _ = std::fs::remove_dir_all(&temp_dir);
    }
    result?;
    Ok(true)
}

#[cfg(target_os = "macos")]
fn stage_macos_update(
    app: &AppHandle,
    info: &UpdateInfo,
    url: &str,
    app_bundle: &Path,
    temp_dir: &Path,
) -> Result<(), String> {
    use std::{fs, process::Command};

    let archive = temp_dir.join("update.app.tar.gz");
    let mut download = Command::new("/usr/bin/curl")
        .args([
            "-fsSL",
            "--connect-timeout",
            "15",
            "--max-time",
            "240",
            "-o",
        ])
        .arg(&archive)
        .arg(url)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("下载失败: {e}"))?;
    let mut throttle = ProgressThrottle::new(std::time::Duration::from_millis(120));
    emit_update_download_progress(app, info, 0, &mut throttle);
    loop {
        match download.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    return Err("下载 macOS 更新包失败".to_string());
                }
                break;
            }
            Ok(None) => {
                let downloaded = fs::metadata(&archive).map(|meta| meta.len()).unwrap_or(0);
                emit_update_download_progress(app, info, downloaded, &mut throttle);
                std::thread::sleep(std::time::Duration::from_millis(120));
            }
            Err(e) => return Err(format!("等待下载完成失败: {e}")),
        }
    }
    let downloaded = fs::metadata(&archive).map(|meta| meta.len()).unwrap_or(0);
    emit_update_download_progress(app, info, downloaded, &mut throttle);

    if let Some(expected) = info.asset_sha256.as_deref() {
        emit_progress(
            app,
            "verifying",
            "正在校验安装包完整性...",
            Some(info.clone()),
        );
        let checksum = Command::new("/usr/bin/shasum")
            .args(["-a", "256"])
            .arg(&archive)
            .output()
            .map_err(|e| format!("校验失败: {e}"))?;
        let output = String::from_utf8_lossy(&checksum.stdout);
        if !checksum.status.success() || output.split_whitespace().next() != Some(expected) {
            return Err("安装包 SHA-256 校验未通过".to_string());
        }
    }

    let extracted = temp_dir.join("extracted");
    fs::create_dir(&extracted).map_err(|e| format!("无法创建解压目录: {e}"))?;
    let untar = Command::new("/usr/bin/tar")
        .arg("-xzf")
        .arg(&archive)
        .arg("-C")
        .arg(&extracted)
        .output()
        .map_err(|e| format!("解压失败: {e}"))?;
    if !untar.status.success() {
        return Err("解压更新包失败".to_string());
    }

    let new_app = if let Some(channel) = release_channel() {
        let bundle = extracted.join(format!("{}.app", channel.product_name));
        verify_edition_macos_bundle(&bundle, channel.bundle_id, &info.latest_version)?;
        bundle
    } else {
        let bundle = fs::read_dir(&extracted)
            .map_err(|e| format!("无法读取更新包: {e}"))?
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .find(|path| path.is_dir() && path.extension().is_some_and(|ext| ext == "app"))
            .ok_or_else(|| "更新包内未找到 .app 程序".to_string())?;
        let _ = Command::new("/usr/bin/xattr")
            .args(["-dr", "com.apple.quarantine"])
            .arg(&bundle)
            .status();
        bundle
    };

    emit_progress(
        app,
        "installing",
        format!("正在安装 v{} 并重启...", info.latest_version),
        Some(info.clone()),
    );
    // Pass paths as arguments so bundle names, including user renames, are preserved verbatim.
    let swap = r#"
        pid="$1"
        current="$2"
        incoming="$3"
        work="$4"
        release="$5"
        backup="$work/backup.app"

        for i in $(seq 1 50); do
            kill -0 "$pid" 2>/dev/null || break
            sleep 0.2
        done
        if kill -0 "$pid" 2>/dev/null; then
            rm -rf "$work"
            /usr/bin/open "$release"
            exit 1
        fi

        if mv "$current" "$backup"; then
            if mv "$incoming" "$current"; then
                if /usr/bin/open -n "$current"; then
                    rm -rf "$work"
                    exit 0
                fi
                mv "$current" "$incoming" || exit 1
            fi
            mv "$backup" "$current" || exit 1
        fi
        /usr/bin/open -n "$current"
        rm -rf "$work"
        /usr/bin/open "$release"
        exit 1
    "#;
    Command::new("/bin/sh")
        .args(["-c", swap, "kurocat-updater"])
        .arg(std::process::id().to_string())
        .arg(app_bundle)
        .arg(new_app)
        .arg(temp_dir)
        .arg(&info.release_url)
        .spawn()
        .map_err(|e| format!("启动更新脚本失败: {e}"))?;

    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(450));
        app.exit(0);
    });
    Ok(())
}

pub fn perform_update_install(app: &AppHandle, version: &str) -> Result<(), String> {
    let result = (|| {
        let mut restarting = UPDATE_OPERATION
            .lock()
            .map_err(|_| "更新任务异常".to_string())?;
        if *restarting {
            return Ok(());
        }
        let info = get_cached_update_info()
            .filter(|info| info.has_update && info.latest_version == version)
            .ok_or_else(|| "更新版本已变更，请重新检查更新".to_string())?;

        #[cfg(windows)]
        {
            *restarting = install_windows_update(app, &info)?;
        }
        #[cfg(target_os = "macos")]
        {
            *restarting = install_macos_update(app, &info)?;
        }
        #[cfg(all(not(windows), not(target_os = "macos")))]
        {
            let target_url = info.download_url.as_deref().unwrap_or(&info.release_url);
            open_url_in_browser(target_url);
            emit_progress(
                app,
                "opened",
                format!("已在浏览器打开 v{} 安装包下载页", info.latest_version),
                Some(info),
            );
            // Keep the lock scoped to this browser handoff.
            *restarting = false;
        }
        Ok(())
    })();
    if let Err(error) = &result {
        emit_progress(app, "install_error", error, get_cached_update_info());
    }
    result
}

pub fn check_or_install_from_tray(app: &AppHandle) {
    if release_channel().is_some() {
        if let Some(info) =
            get_cached_update_info().filter(|info| info.has_update && info.download_url.is_some())
        {
            let _ = perform_update_install(app, &info.latest_version);
            return;
        }
    }

    emit_progress(app, "checking", "正在检查新版本...", None);
    match check_latest_update() {
        Ok(info) => {
            let (stage, message) = if info.has_update {
                (
                    "manual_available",
                    format!("发现新版本 v{}", info.latest_version),
                )
            } else {
                (
                    "up_to_date",
                    format!("已是最新版本 v{}", info.current_version),
                )
            };
            emit_progress(app, stage, message, Some(info));
        }
        Err(error) => emit_progress(app, "error", error, None),
    }
}

pub fn start_background_update_checker(app: AppHandle) {
    std::thread::spawn(move || {
        // Gentle initial delay after launch so startup stays instant & quiet
        std::thread::sleep(std::time::Duration::from_secs(8));
        loop {
            if let Ok(info) = check_latest_update() {
                if info.has_update {
                    emit_progress(
                        &app,
                        "available",
                        format!("发现新版本 v{}", info.latest_version),
                        Some(info),
                    );
                }
            }
            // Re-check every 6 hours while running
            std::thread::sleep(std::time::Duration::from_secs(6 * 3600));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_works() {
        assert!(is_newer_version("4.4.0", "4.3.0"));
        assert!(is_newer_version("v4.10.0", "4.4.0"));
        assert!(is_newer_version("5.0.0", "4.9.9"));
        assert!(!is_newer_version("4.4.0", "4.4.0"));
        assert!(!is_newer_version("v4.3.9", "4.4.0"));
    }

    #[test]
    fn sha256_extraction_validates_hex() {
        let valid = Some("sha256:05c1be2c444f5303770f6d59e216bc0ed7b69321fc44368e4ec231405570f950".to_string());
        assert_eq!(
            extract_sha256(&valid).as_deref(),
            Some("05c1be2c444f5303770f6d59e216bc0ed7b69321fc44368e4ec231405570f950")
        );
        assert_eq!(extract_sha256(&Some("sha256:short".to_string())), None);
    }

    #[test]
    fn qianyi_mirror_latest_json_parses_assets_and_digest() {
        let sample = r#"{
            "tag_name": "v9.9.9",
            "html_url": "https://qianyi.one/kurocat/",
            "body": "Performance & UX update",
            "assets": [
                {
                    "name": "KuroCat-9.9.9-x64-setup.exe",
                    "browser_download_url": "https://qianyi.one/kurocat/releases/v9.9.9/KuroCat-9.9.9-x64-setup.exe",
                    "size": 2250000,
                    "digest": "sha256:05c1be2c444f5303770f6d59e216bc0ed7b69321fc44368e4ec231405570f950"
                },
                {
                    "name": "KuroCat-9.9.9-macos-universal.app.tar.gz",
                    "browser_download_url": "https://qianyi.one/kurocat/releases/v9.9.9/KuroCat-9.9.9-macos-universal.app.tar.gz",
                    "size": 3100000,
                    "digest": "sha256:05c1be2c444f5303770f6d59e216bc0ed7b69321fc44368e4ec231405570f950"
                }
            ]
        }"#;
        let rel: GhRelease = serde_json::from_str(sample).expect("parse mirror json");
        assert!(is_newer_version(&rel.tag_name, CURRENT_VERSION));
        let win_asset = select_asset(&rel.assets, "windows-nsis").expect("select win nsis");
        assert!(win_asset.browser_download_url.starts_with("https://qianyi.one/"));
        assert_eq!(
            extract_sha256(&win_asset.digest).as_deref(),
            Some("05c1be2c444f5303770f6d59e216bc0ed7b69321fc44368e4ec231405570f950")
        );
        let mac_asset = select_asset(&rel.assets, "macos-app").expect("select mac tar.gz");
        assert!(mac_asset.name.ends_with(".app.tar.gz"));
    }

    #[test]
    fn duo_update_uses_highest_stable_duo_tag_and_exact_platform_assets() {
        let releases: Vec<GhRelease> = serde_json::from_value(serde_json::json!([
            {"tag_name": "v10.0.0"},
            {"tag_name": "v9.0.0-duo", "prerelease": true},
            {"tag_name": "v8.0.0-duo", "draft": true},
            {"tag_name": "v7.0.0-preview-duo"},
            {"tag_name": "v6.0-duo"},
            {"tag_name": "v5.9.0-duo"},
            {"tag_name": "v5.10.0-duo", "assets": [
                duo_asset_fixture("KuroCat-5.10.0-duo-x64-setup.exe"),
                duo_asset_fixture("KuroCat-v5.10.0-duo-macos-universal.app.tar.gz"),
                duo_asset_fixture("TudouFacai-Windows-x64-v5.10.0.exe"),
                duo_asset_fixture("TudouFacai-macOS-universal-v5.10.0.app.tar.gz"),
            ]},
        ]))
        .unwrap();

        #[cfg(target_arch = "x86_64")]
        {
            let windows = edition_update_info(&DUO_CHANNEL, &releases, "5.9.0", "windows-portable").unwrap();
            assert_eq!(
                windows.asset_name.as_deref(),
                Some("TudouFacai-Windows-x64-v5.10.0.exe")
            );
            assert_eq!(windows.asset_sha256.as_deref(), Some(DUO_TEST_SHA));
            assert!(windows.has_update);
        }
        let macos = edition_update_info(&DUO_CHANNEL, &releases, "5.10.0", "macos-app").unwrap();
        assert_eq!(
            macos.asset_name.as_deref(),
            Some("TudouFacai-macOS-universal-v5.10.0.app.tar.gz")
        );
        assert_eq!(
            macos.release_url,
            format!("{PET_RELEASE_TAG_URL}v5.10.0-duo")
        );
        assert!(!macos.has_update);
    }

    const DUO_TEST_SHA: &str = "05c1be2c444f5303770f6d59e216bc0ed7b69321fc44368e4ec231405570f950";

    #[test]
    fn hachiware_updates_stay_on_the_standalone_release_channel() {
        let tag = "v5.10.0-hachiware";
        let app = "KuroCatHachiware-macOS-universal-v5.10.0.app.tar.gz";
        let windows = "KuroCatHachiware-Windows-x64-v5.10.0.exe";
        let asset = |name, tag| serde_json::json!({
            "name": name,
            "browser_download_url": format!("{PET_DOWNLOAD_URL}{tag}/{name}"),
            "digest": format!("sha256:{DUO_TEST_SHA}"),
        });
        let releases: Vec<GhRelease> = serde_json::from_value(serde_json::json!([
            {"tag_name": "v10.0.0"},
            {"tag_name": "v9.0.0-duo"},
            {"tag_name": "v8.0.0-hachiware", "draft": true},
            {"tag_name": "v7.0.0-hachiware", "prerelease": true},
            {"tag_name": "v5.9.0-hachiware"},
            {"tag_name": tag, "assets": [asset(app, "v5.10.0-duo"), asset(app, tag), asset(windows, tag)]}
        ]))
        .unwrap();
        assert!(edition_update_info(&HACHIWARE_CHANNEL, &releases[..2], "5.9.0", "macos-app").is_err());
        let macos = edition_update_info(&HACHIWARE_CHANNEL, &releases, "5.9.0", "macos-app").unwrap();
        assert!(macos.has_update);
        assert_eq!(macos.release_url, format!("{PET_RELEASE_TAG_URL}{tag}"));
        assert_eq!(macos.download_url, Some(format!("{PET_DOWNLOAD_URL}{tag}/{app}")));
        assert_eq!(macos.asset_sha256.as_deref(), Some(DUO_TEST_SHA));
        if cfg!(target_arch = "x86_64") {
            let info = edition_update_info(&HACHIWARE_CHANNEL, &releases, "5.9.0", "windows-portable").unwrap();
            assert_eq!(info.asset_name.as_deref(), Some(windows));
        }
    }

    #[test]
    fn hachiware_check_uses_its_release_manifest_when_the_api_is_rate_limited() {
        let tag = "v5.10.0-hachiware";
        let macos = "KuroCatHachiware-macOS-universal-v5.10.0.app.tar.gz";
        let windows = "KuroCatHachiware-Windows-x64-v5.10.0.exe";
        let asset = |name| serde_json::json!({
            "name": name,
            "browser_download_url": format!("{PET_DOWNLOAD_URL}{tag}/{name}"),
            "digest": format!("sha256:{DUO_TEST_SHA}"),
            "size": 12345,
        });
        let manifest = serde_json::json!({"tag_name": tag, "assets": [asset(macos), asset(windows)]});
        let api_unavailable = || Err("服务器返回 HTTP 403".to_string());
        let fetch = |kind, current| edition_update_from_sources(
            &HACHIWARE_CHANNEL,
            current,
            kind,
            api_unavailable,
            |url| {
                assert_eq!(url, HACHIWARE_UPDATE_MANIFEST);
                assert_ne!(url, DUO_UPDATE_MANIFEST);
                Ok(manifest.to_string())
            },
        );
        let info = fetch("macos-app", "5.9.0").unwrap();
        assert!(info.has_update);
        assert_eq!(info.download_url, Some(format!("{PET_DOWNLOAD_URL}{tag}/{macos}")));
        assert_eq!(info.asset_sha256.as_deref(), Some(DUO_TEST_SHA));
        assert_eq!(info.asset_size, Some(12345));
        assert!(!fetch("macos-app", "5.10.0").unwrap().has_update);
        if cfg!(target_arch = "x86_64") {
            assert_eq!(fetch("windows-portable", "5.9.0").unwrap().asset_name.as_deref(), Some(windows));
        }
        assert!(edition_update_from_sources(
            &HACHIWARE_CHANNEL,
            "5.9.0",
            "macos-app",
            api_unavailable,
            |_| Ok(r#"{"tag_name":"v10.0.0-duo"}"#.to_string()),
        ).is_err());
    }

    fn duo_asset_fixture(name: &str) -> serde_json::Value {
        serde_json::json!({
            "name": name,
            "browser_download_url": format!("{PET_DOWNLOAD_URL}v5.10.0-duo/{name}"),
            "digest": format!("sha256:{DUO_TEST_SHA}"),
        })
    }

    #[test]
    fn duo_update_requires_a_verified_archive_from_the_duo_release() {
        let archive = "TudouFacai-macOS-universal-v5.10.0.app.tar.gz";
        let mut no_digest = duo_asset_fixture(archive);
        no_digest["digest"] = serde_json::Value::Null;
        let mut wrong_url = duo_asset_fixture(archive);
        wrong_url["browser_download_url"] =
            "https://github.com/qianyiai/kurocat/releases/download/v5.10.0/other.app.tar.gz".into();

        for candidate in [
            no_digest,
            wrong_url,
            duo_asset_fixture("TudouFacai-macOS-universal-v5.10.0.dmg"),
        ] {
            let releases: Vec<GhRelease> = serde_json::from_value(serde_json::json!([
                {"tag_name": "v5.10.0-duo", "assets": [candidate]},
            ]))
            .unwrap();
            let info = edition_update_info(&DUO_CHANNEL, &releases, "5.9.0", "macos-app").unwrap();
            assert!(info.has_update);
            assert!(info.download_url.is_none());
            assert!(info.asset_sha256.is_none());
        }
    }

    #[test]
    fn pure_rust_sha256_matches_nist_vectors() {
        let h_empty = Sha256::new();
        assert_eq!(
            h_empty.finish_hex(),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        let mut h_abc = Sha256::new();
        h_abc.update(b"abc");
        assert_eq!(
            h_abc.finish_hex(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let mut h_long = Sha256::new();
        h_long.update(b"abcdbcdecdefdefgefghfghighijhijk");
        h_long.update(b"ijkljklmklmnlmnomnopnopq");
        assert_eq!(
            h_long.finish_hex(),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn http_url_parser_handles_github_endpoints() {
        let (https, host, port, path) =
            parse_http_url("https://api.github.com/repos/qianyiai/kurocat/releases/latest").unwrap();
        assert!(https);
        assert_eq!(host, "api.github.com");
        assert_eq!(port, 443);
        assert_eq!(path, "/repos/qianyiai/kurocat/releases/latest");

        let (https2, host2, port2, path2) =
            parse_http_url("http://127.0.0.1:8080/dl?v=1").unwrap();
        assert!(!https2);
        assert_eq!(host2, "127.0.0.1");
        assert_eq!(port2, 8080);
        assert_eq!(path2, "/dl?v=1");
    }

    #[test]
    fn update_progress_event_serializes_camel_case_bytes() {
        assert_eq!(download_percent(0, Some(200)), Some(0));
        assert_eq!(download_percent(50, Some(200)), Some(25));
        assert_eq!(download_percent(250, Some(200)), Some(100));
        assert_eq!(download_percent(50, Some(0)), None);
        assert_eq!(download_percent(50, None), None);

        let mut throttle = ProgressThrottle::new(std::time::Duration::from_secs(60));
        assert!(throttle.should_emit(0, Some(100)));
        assert!(!throttle.should_emit(50, Some(100)));
        assert!(throttle.should_emit(100, Some(100)));

        let event = UpdateProgressEvent {
            stage: "downloading".into(),
            message: "正在下载 v5.5.0 (50%)".into(),
            info: None,
            downloaded_bytes: Some(1024),
            total_bytes: Some(2048),
        };
        let json = serde_json::to_value(&event).unwrap();
        assert_eq!(json["downloadedBytes"], 1024);
        assert_eq!(json["totalBytes"], 2048);
        let legacy: UpdateProgressEvent =
            serde_json::from_str(r#"{"stage":"downloading","message":"下载中"}"#).unwrap();
        assert_eq!(legacy.downloaded_bytes, None);
        assert_eq!(legacy.total_bytes, None);
    }

    #[test]
    #[ignore = "requires live internet access to GitHub API"]
    fn live_check_latest_update_uses_native_http() {
        let info = check_latest_update().expect("native WinHTTP release check should succeed");
        assert!(!info.latest_version.is_empty());
        assert!(info.download_url.is_some());
    }
}
