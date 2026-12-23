use crate::{config::app_data_dir, obs, updater};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{ipc::Response, AppHandle, Emitter};

const BASE_URL: &str = "https://kyle-z.com/chiikawa-hachiware/outfits";
const CATALOG_SCHEMA_VERSION: u32 = 2;
const MAX_CATALOG_BYTES: usize = 512 * 1024;
const MAX_MODEL_BYTES: usize = 4 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES: usize = 2 * 1024 * 1024;
const SPEECH_SCHEMA_VERSION: u32 = 1;
const MAX_SPEECH_CATALOG_BYTES: usize = 128 * 1024;
const MAX_SPEECH_BYTES: usize = 64 * 1024;
const SPEECH_CATALOG_TTL: Duration = Duration::from_secs(60);
const HACHIWARE_RIG_VERSION: u32 = 1;
const MAX_OUTFITS: usize = 500;
static CATALOG_IO: Mutex<()> = Mutex::new(());
static TRANSFERS: Mutex<()> = Mutex::new(());
static STORE: Mutex<()> = Mutex::new(());
static SPEECH_CATALOG_CACHE: Mutex<Option<(Instant, HashMap<String, OutfitSpeech>)>> = Mutex::new(None);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Outfit {
    pub id: String,
    pub name: String,
    pub version: u32,
    pub rig_version: u32,
    #[serde(default)]
    pub thumbnail: bool,
    pub sha256: String,
    pub bytes: usize,
    #[serde(default)]
    pub holiday_dates: Vec<[u8; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<OutfitSource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum OutfitSource {
    Official,
    Community,
}

// Speech packs use their own manifest and files so the main catalog schema and
// local Outfit metadata stay compatible with older clients.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OutfitSpeech {
    version: u32,
    sha256: String,
    bytes: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SpeechCatalog {
    schema_version: u32,
    packs: HashMap<String, OutfitSpeech>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Catalog {
    schema_version: u32,
    outfits: Vec<Outfit>,
}

fn valid_id(id: &str) -> bool {
    id != "classic"
        && !id.is_empty()
        && id.len() <= 48
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn valid_digest(digest: &str) -> bool {
    digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn valid_entry(outfit: &Outfit) -> bool {
    const MONTH_DAYS: [u8; 12] = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    valid_id(&outfit.id)
        && !outfit.name.trim().is_empty()
        && outfit.name.chars().count() <= 48
        && !outfit.name.chars().any(char::is_control)
        && outfit.version > 0
        && outfit.rig_version > 0
        && valid_digest(&outfit.sha256)
        && (20..=MAX_MODEL_BYTES).contains(&outfit.bytes)
        && outfit.holiday_dates.len() <= 31
        && outfit.holiday_dates.iter().all(|[month, day]| {
            (1..=12).contains(month) && (1..=MONTH_DAYS[*month as usize - 1]).contains(day)
        })
}

fn valid_text(text: &str, limit: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= limit && !text.chars().any(char::is_control)
}

fn valid_date(date: &str) -> bool {
    let bytes = date.as_bytes();
    bytes.len() == 10 && bytes.iter().enumerate().all(|(i, byte)| {
        if i == 4 || i == 7 { *byte == b'-' } else { byte.is_ascii_digit() }
    })
}

fn parse_catalog(raw: &[u8]) -> Result<Vec<Outfit>, String> {
    if raw.len() > MAX_CATALOG_BYTES {
        return Err("装扮目录文件过大".into());
    }
    let catalog: Catalog = serde_json::from_slice(raw)
        .map_err(|_| "装扮目录格式无效".to_string())?;
    if catalog.schema_version != CATALOG_SCHEMA_VERSION || catalog.outfits.len() > MAX_OUTFITS {
        return Err("客户端暂不支持这个装扮目录".into());
    }
    let mut ids = HashSet::new();
    if catalog.outfits.iter().any(|outfit| {
        !valid_entry(outfit) || !ids.insert(&outfit.id)
            || !outfit.author.as_deref().is_some_and(|text| valid_text(text, 64))
            || outfit.tags.len() > 8 || outfit.tags.iter().any(|tag| !valid_text(tag, 24))
            || !outfit.published_at.as_deref().is_some_and(valid_date)
            || outfit.asset_source.as_ref().is_some_and(|text| !valid_text(text, 320))
            || outfit.license.as_ref().is_some_and(|text| !valid_text(text, 320))
            || outfit.source.is_none()
    }) {
        return Err("装扮目录包含无效或重复的装扮".into());
    }
    Ok(catalog.outfits.into_iter().filter(|item| item.rig_version == HACHIWARE_RIG_VERSION).collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MarketCatalog {
    outfits: Vec<Outfit>,
    cached: bool,
    fetched_at: u64,
    speech: HashMap<String, OutfitSpeech>,
    local_speech: HashMap<String, OutfitSpeech>,
}

fn read_catalog(refresh: bool, allow_cache: bool) -> Result<MarketCatalog, String> {
    use std::time::{SystemTime, UNIX_EPOCH};
    let _guard = CATALOG_IO.lock().unwrap();
    let dir = app_data_dir();
    let path = dir.join("outfit-market.json");
    let cached = || {
        let outfits = parse_catalog(&read_bounded(&path, MAX_CATALOG_BYTES).ok()?).ok()?;
        let modified = fs::metadata(&path).ok()?.modified().ok()?;
        let fetched_at = modified.duration_since(UNIX_EPOCH).ok()?.as_secs();
        Some(MarketCatalog {
            outfits, cached: true, fetched_at,
            speech: HashMap::new(), local_speech: HashMap::new(),
        })
    };
    if !refresh {
        if let Some(catalog) = cached() {
            return Ok(catalog);
        }
    }

    let download = || -> Result<MarketCatalog, String> {
        let bytes = updater::fetch_bounded_https(&format!("{BASE_URL}/index.json"), MAX_CATALOG_BYTES)?;
        let outfits = parse_catalog(&bytes)?;
        if fs::create_dir_all(&dir).is_ok() {
            let _ = replace_file(&path, &bytes);
        }
        let fetched_at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
        Ok(MarketCatalog {
            outfits, cached: false, fetched_at,
            speech: HashMap::new(), local_speech: HashMap::new(),
        })
    };
    download().or_else(|error| {
        if allow_cache { cached().ok_or(error) } else { Err(error) }
    })
}

fn outfits_dir() -> PathBuf {
    app_data_dir().join("hachiware-outfits")
}

fn model_path(root: &Path, id: &str, digest: &str) -> PathBuf {
    root.join(format!("{id}-{digest}.glb"))
}

fn thumbnail_path(root: &Path, id: &str) -> PathBuf {
    root.join(format!("{id}.png"))
}

fn speech_dir(root: &Path) -> PathBuf {
    root.join("speech")
}

fn speech_meta_path(root: &Path, id: &str) -> PathBuf {
    speech_dir(root).join(format!("{id}.json"))
}

fn speech_data_path(root: &Path, id: &str, version: u32) -> PathBuf {
    speech_dir(root).join(format!("{id}-{version}.json"))
}

fn valid_speech(spec: &OutfitSpeech) -> bool {
    spec.version > 0 && valid_digest(&spec.sha256) && (2..=MAX_SPEECH_BYTES).contains(&spec.bytes)
}

fn parse_speech_catalog(raw: &[u8]) -> Result<HashMap<String, OutfitSpeech>, String> {
    if raw.len() > MAX_SPEECH_CATALOG_BYTES {
        return Err("装扮台词目录文件过大".into());
    }
    let catalog: SpeechCatalog = serde_json::from_slice(raw)
        .map_err(|_| "装扮台词目录格式无效".to_string())?;
    if catalog.schema_version != SPEECH_SCHEMA_VERSION || catalog.packs.len() > MAX_OUTFITS
        || catalog.packs.iter().any(|(id, spec)| !valid_id(id) || !valid_speech(spec))
    {
        return Err("客户端暂不支持或包含无效项的台词目录".into());
    }
    Ok(catalog.packs)
}

fn read_speech_catalog(refresh: bool) -> Result<HashMap<String, OutfitSpeech>, String> {
    if !refresh {
        let guard = SPEECH_CATALOG_CACHE.lock().unwrap();
        if let Some((fetched_at, packs)) = guard.as_ref() {
            if fetched_at.elapsed() < SPEECH_CATALOG_TTL {
                return Ok(packs.clone());
            }
        }
    }
    let bytes = updater::fetch_bounded_https(
        &format!("{BASE_URL}/speech/index.json"),
        MAX_SPEECH_CATALOG_BYTES,
    )?;
    let packs = parse_speech_catalog(&bytes)?;
    *SPEECH_CATALOG_CACHE.lock().unwrap() = Some((Instant::now(), packs.clone()));
    Ok(packs)
}

fn valid_speech_bytes(spec: &OutfitSpeech, bytes: &[u8]) -> bool {
    bytes.len() == spec.bytes
        && (2..=MAX_SPEECH_BYTES).contains(&bytes.len())
        && updater::sha256_hex(bytes) == spec.sha256
        && serde_json::from_slice::<Value>(bytes).is_ok_and(|value| value.is_object())
}

fn read_cached_speech(root: &Path, id: &str) -> Option<Vec<u8>> {
    if !valid_id(id) {
        return None;
    }
    let raw = read_bounded(&speech_meta_path(root, id), 4096).ok()?;
    let spec: OutfitSpeech = serde_json::from_slice(&raw).ok()?;
    if !valid_speech(&spec) {
        return None;
    }
    let bytes = read_bounded(&speech_data_path(root, id, spec.version), spec.bytes).ok()?;
    valid_speech_bytes(&spec, &bytes).then_some(bytes)
}

fn install_speech(root: &Path, id: &str, spec: &OutfitSpeech, bytes: &[u8]) -> Result<(), String> {
    if !valid_id(id) || !valid_speech(spec) || !valid_speech_bytes(spec, bytes) {
        return Err("装扮台词包校验失败".into());
    }
    fs::create_dir_all(speech_dir(root)).map_err(|e| e.to_string())?;
    let previous = read_bounded(&speech_meta_path(root, id), 4096).ok()
        .and_then(|raw| serde_json::from_slice::<OutfitSpeech>(&raw).ok());
    replace_file(&speech_data_path(root, id, spec.version), bytes).map_err(|e| e.to_string())?;
    replace_file(
        &speech_meta_path(root, id),
        &serde_json::to_vec(spec).map_err(|e| e.to_string())?,
    ).map_err(|e| e.to_string())?;
    if let Some(old) = previous.filter(|old| old.version != spec.version) {
        let _ = fs::remove_file(speech_data_path(root, id, old.version));
    }
    Ok(())
}

fn clear_speech(root: &Path, id: &str) {
    if !valid_id(id) {
        return;
    }
    if let Some(previous) = read_bounded(&speech_meta_path(root, id), 4096).ok()
        .and_then(|raw| serde_json::from_slice::<OutfitSpeech>(&raw).ok())
    {
        let _ = fs::remove_file(speech_data_path(root, id, previous.version));
    }
    let _ = fs::remove_file(speech_meta_path(root, id));
}

fn fetch_speech_pack(id: &str, spec: &OutfitSpeech) -> Result<Vec<u8>, String> {
    let url = format!("{BASE_URL}/speech/{}-{}.json", id, spec.version);
    let bytes = updater::fetch_bounded_https(&url, MAX_SPEECH_BYTES)?;
    if !valid_speech_bytes(spec, &bytes) {
        return Err("装扮台词包大小或 SHA-256 校验失败".into());
    }
    Ok(bytes)
}

fn installed_speech_in(root: &Path) -> HashMap<String, OutfitSpeech> {
    let mut map = HashMap::new();
    for entry in fs::read_dir(speech_dir(root)).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        let Some(id) = path.file_stem().and_then(|stem| stem.to_str()) else {
            continue;
        };
        if !valid_id(id) {
            continue;
        }
        if let Ok(raw) = read_bounded(&path, 4096) {
            if let Ok(spec) = serde_json::from_slice::<OutfitSpeech>(&raw) {
                if read_cached_speech(root, id).is_some() {
                    map.insert(id.to_string(), spec);
                }
            }
        }
    }
    map
}

fn verified_model_in(root: &Path, id: &str, digest: &str) -> Option<Vec<u8>> {
    if !valid_id(id) || !valid_digest(digest) {
        return None;
    }
    let outfit = read_entry(root, id).filter(|outfit| outfit.sha256 == digest)?;
    verified_bytes(root, &outfit).ok()
}

// Speech is an explicitly downloaded, locally cached asset; wearing never fetches it over the network.
fn read_speech(id: &str) -> Result<Vec<u8>, String> {
    if !valid_id(id) {
        return Err("装扮 ID 无效".into());
    }
    let _guard = STORE.lock().unwrap();
    read_cached_speech(&outfits_dir(), id)
        .ok_or_else(|| "该装扮尚未下载专属台词包".into())
}

fn valid_thumbnail(bytes: &[u8]) -> bool {
    (8..=MAX_THUMBNAIL_BYTES).contains(&bytes.len()) && &bytes[..8] == b"\x89PNG\r\n\x1a\n"
}

fn read_bounded(path: &Path, limit: usize) -> std::io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    File::open(path)?.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "装扮文件过大"));
    }
    Ok(bytes)
}

fn read_entry(root: &Path, id: &str) -> Option<Outfit> {
    if !valid_id(id) {
        return None;
    }
    let raw = read_bounded(&root.join(format!("{id}.json")), 8192).ok()?;
    let outfit: Outfit = serde_json::from_slice(&raw).ok()?;
    (outfit.id == id && outfit.rig_version == HACHIWARE_RIG_VERSION && valid_entry(&outfit)).then_some(outfit)
}

fn installed_in(root: &Path) -> Vec<Outfit> {
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut outfits: Vec<_> = entries.flatten().filter_map(|entry| {
        let path = entry.path();
        if path.extension()?.to_str()? != "json" {
            return None;
        }
        let outfit = read_entry(root, path.file_stem()?.to_str()?)?;
        let model = model_path(root, &outfit.id, &outfit.sha256);
        (fs::metadata(model).ok()?.len() == outfit.bytes as u64).then_some(outfit)
    }).collect();
    outfits.sort_by(|a, b| a.id.cmp(&b.id));
    outfits
}

fn contains_external_reference(value: &Value) -> bool {
    match value {
        Value::Object(fields) => fields.contains_key("uri") || fields.values().any(contains_external_reference),
        Value::Array(items) => items.iter().any(contains_external_reference),
        _ => false,
    }
}

fn valid_model(bytes: &[u8]) -> bool {
    if bytes.len() < 20 || &bytes[..8] != b"glTF\x02\x00\x00\x00" || &bytes[16..20] != b"JSON" {
        return false;
    }
    let length = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let json_length = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    if length != bytes.len() || json_length > length - 20 || json_length % 4 != 0 {
        return false;
    }
    let bin = 20 + json_length;
    let Some(header) = bytes.get(bin..bin + 8) else {
        return false;
    };
    let bin_length = u32::from_le_bytes(header[..4].try_into().unwrap()) as usize;
    if &header[4..] != b"BIN\0" || bin_length == 0 || bin_length != length - bin - 8 {
        return false;
    }
    let Ok(document) = serde_json::from_slice::<Value>(&bytes[20..bin]) else {
        return false;
    };
    if contains_external_reference(&document) || document.get("skins").is_some()
        || document.get("animations").is_some() {
        return false;
    }
    if let Some(extensions) = document.get("extensionsUsed") {
        if !extensions.as_array().is_some_and(|values| values.iter().all(|v| v == "KHR_materials_unlit")) {
            return false;
        }
    }
    let scene = document.get("scene").and_then(Value::as_u64).unwrap_or(0) as usize;
    let (Some(nodes), Some(roots)) = (
        document.get("nodes").and_then(Value::as_array),
        document.get("scenes").and_then(|scenes| scenes.get(scene))
            .and_then(|scene| scene.get("nodes")).and_then(Value::as_array),
    ) else {
        return false;
    };
    roots.iter().filter_map(Value::as_u64).any(|index| {
        let name = nodes.get(index as usize).and_then(|node| node.get("name"));
        matches!(name.and_then(Value::as_str), Some("head" | "body"))
    })
}

fn verified_bytes(root: &Path, outfit: &Outfit) -> Result<Vec<u8>, String> {
    let bytes = read_bounded(&model_path(root, &outfit.id, &outfit.sha256), outfit.bytes)
        .map_err(|_| "装扮文件缺失，请重新下载".to_string())?;
    if bytes.len() != outfit.bytes || updater::sha256_hex(&bytes) != outfit.sha256 {
        return Err("装扮文件校验失败，请重新下载".into());
    }
    Ok(bytes)
}

fn replace_file(target: &Path, contents: &[u8]) -> std::io::Result<()> {
    // Writes are serialized. The metadata is replaced only after the verified model exists.
    let temporary = target.with_extension("part");
    let mut file = OpenOptions::new().create(true).truncate(true).write(true).open(&temporary)?;
    let result = file.write_all(contents).and_then(|_| file.sync_all());
    drop(file);
    let result = result.and_then(|_| fs::rename(&temporary, target));
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

fn install_into(root: &Path, outfit: &Outfit, bytes: &[u8]) -> Result<Vec<Outfit>, String> {
    if !valid_entry(outfit) || bytes.len() != outfit.bytes || updater::sha256_hex(bytes) != outfit.sha256 {
        return Err("装扮的 SHA-256 或文件大小校验失败".into());
    }
    if !valid_model(bytes) {
        return Err("装扮模型格式无效".into());
    }
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let previous = read_entry(root, &outfit.id);
    if previous.as_ref().is_some_and(|old| old.version > outfit.version) {
        return Err("本地装扮版本比市场版本新".into());
    }
    replace_file(&model_path(root, &outfit.id, &outfit.sha256), bytes).map_err(|e| e.to_string())?;
    replace_file(
        &root.join(format!("{}.json", outfit.id)),
        &serde_json::to_vec(outfit).map_err(|e| e.to_string())?,
    ).map_err(|e| e.to_string())?;
    if let Some(old) = previous.filter(|old| old.sha256 != outfit.sha256) {
        let _ = fs::remove_file(model_path(root, &old.id, &old.sha256));
    }
    Ok(installed_in(root))
}

pub(crate) fn installed() -> Vec<Outfit> {
    let _guard = STORE.lock().unwrap();
    installed_in(&outfits_dir())
}

pub(crate) fn read_model(id: &str, digest: &str) -> Result<Vec<u8>, String> {
    let _guard = STORE.lock().unwrap();
    let root = outfits_dir();
    let outfit = read_entry(&root, id).filter(|outfit| outfit.sha256 == digest)
        .ok_or_else(|| "该装扮尚未安装".to_string())?;
    verified_bytes(&root, &outfit)
}

#[tauri::command]
pub(crate) async fn get_outfit_market(refresh: bool) -> Result<MarketCatalog, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut catalog = read_catalog(refresh, true)?;
        catalog.speech = read_speech_catalog(refresh).unwrap_or_default();
        catalog.local_speech = {
            let _guard = STORE.lock().unwrap();
            installed_speech_in(&outfits_dir())
        };
        Ok(catalog)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn get_installed_outfits() -> Result<Vec<Outfit>, String> {
    tauri::async_runtime::spawn_blocking(installed).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn get_outfit_model(id: String, digest: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || read_model(&id, &digest).map(Response::new))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn get_outfit_speech(id: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || read_speech(&id).map(Response::new))
        .await.map_err(|e| e.to_string())?
}

fn publish(app: &AppHandle, outfits: &[Outfit]) {
    let _ = app.emit("kuro-outfits", outfits);
    if let Ok(json) = serde_json::to_string(outfits) {
        obs::broadcast_raw("outfits", &json);
    }
}

fn fetch_model(entry: &Outfit, on_chunk: impl FnMut(usize)) -> Result<Vec<u8>, String> {
    let url = format!("{BASE_URL}/{}-{}.glb", entry.id, entry.version);
    let bytes = updater::fetch_bounded_https_with_progress(&url, entry.bytes, on_chunk)?;
    if bytes.len() != entry.bytes || updater::sha256_hex(&bytes) != entry.sha256 {
        return Err("SHA-256 或文件大小校验失败".into());
    }
    Ok(bytes)
}

fn fetch_thumbnail(entry: &Outfit) -> Result<Vec<u8>, String> {
    let url = format!("{BASE_URL}/{}-{}.png", entry.id, entry.version);
    let bytes = updater::fetch_bounded_https(&url, MAX_THUMBNAIL_BYTES)?;
    if !valid_thumbnail(&bytes) {
        return Err("缩略图格式无效".into());
    }
    Ok(bytes)
}

fn read_thumbnail(root: &Path, id: &str) -> Option<Vec<u8>> {
    if !valid_id(id) {
        return None;
    }
    read_entry(root, id).filter(|outfit| outfit.thumbnail)?;
    let bytes = read_bounded(&thumbnail_path(root, id), MAX_THUMBNAIL_BYTES).ok()?;
    valid_thumbnail(&bytes).then_some(bytes)
}

fn install_entry(root: &Path, entry: &Outfit, bytes: &[u8], png: Option<&[u8]>) -> Result<Vec<Outfit>, String> {
    let previous = read_entry(root, &entry.id);
    let outfits = install_into(root, entry, bytes)?;
    let target = thumbnail_path(root, &entry.id);
    if let Some(png) = png {
        let _ = replace_file(&target, png);
    } else if !entry.thumbnail || previous.is_some_and(|old| old.sha256 != entry.sha256) {
        let _ = fs::remove_file(target);
    }
    Ok(outfits)
}

#[tauri::command]
pub(crate) async fn get_outfit_thumbnail(id: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = outfits_dir();
        let entry = {
            let _guard = STORE.lock().unwrap();
            if let Some(bytes) = read_thumbnail(&root, &id) {
                return Ok(Response::new(bytes));
            }
            read_entry(&root, &id).filter(|outfit| outfit.thumbnail)
                .ok_or_else(|| "该装扮尚未安装或不支持缩略图".to_string())?
        };
        let png = fetch_thumbnail(&entry)?;
        let _guard = STORE.lock().unwrap();
        if read_entry(&root, &id).is_some_and(|current| current.version <= entry.version) {
            let _ = replace_file(&thumbnail_path(&root, &id), &png);
        }
        Ok(Response::new(png))
    }).await.map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TransferRequest {
    id: String,
    version: u32,
    sha256: String,
}

#[derive(Serialize)]
struct TransferFailure {
    id: String,
    error: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TransferResult {
    failed: Vec<TransferFailure>,
    local_speech: HashMap<String, OutfitSpeech>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SpeechTransferResult {
    failed: Vec<TransferFailure>,
    local_speech: HashMap<String, OutfitSpeech>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OutfitTransferProgress {
    stage: String,
    total: usize,
    completed: usize,
    current_id: Option<String>,
    current_name: Option<String>,
    downloaded_bytes: u64,
    total_bytes: u64,
    current_downloaded_bytes: u64,
    current_total_bytes: u64,
}

fn emit_transfer_progress(app: &AppHandle, progress: &OutfitTransferProgress) {
    let _ = app.emit("kuro-outfit-transfer-progress", progress);
}

#[tauri::command]
pub(crate) async fn transfer_market_outfits(app: AppHandle, targets: Vec<TransferRequest>) -> Result<TransferResult, String> {
    let mut seen = HashSet::new();
    if targets.is_empty() || targets.len() > MAX_OUTFITS || targets.iter().any(|target|
        !valid_id(&target.id) || !valid_digest(&target.sha256) || !seen.insert(&target.id)
    ) {
        return Err("下载请求无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _transfer = TRANSFERS.lock().unwrap();
        let catalog = read_catalog(true, false)?.outfits;
        // Optional speech catalog failure must never block model downloads.
        let speech_catalog = read_speech_catalog(true).ok();
        let root = outfits_dir();
        let total = targets.len();
        let total_bytes = targets.iter().filter_map(|target| {
            catalog.iter().find(|item|
                item.id == target.id && item.version == target.version && item.sha256 == target.sha256
            ).map(|entry| entry.bytes as u64)
        }).sum::<u64>();
        let mut progress = OutfitTransferProgress {
            stage: "downloading".into(),
            total,
            completed: 0,
            current_id: None,
            current_name: None,
            downloaded_bytes: 0,
            total_bytes,
            current_downloaded_bytes: 0,
            current_total_bytes: 0,
        };
        emit_transfer_progress(&app, &progress);
        let mut throttle = updater::ProgressThrottle::new(std::time::Duration::from_millis(100));
        let mut failed = Vec::new();
        for (index, target) in targets.into_iter().enumerate() {
            let entry = catalog.iter().find(|item|
                item.id == target.id && item.version == target.version && item.sha256 == target.sha256
            );
            progress.completed = index;
            progress.current_id = Some(target.id.clone());
            progress.current_name = entry.map(|item| item.name.clone());
            progress.current_downloaded_bytes = 0;
            progress.current_total_bytes = entry.map_or(0, |item| item.bytes as u64);
            progress.stage = "downloading".into();
            emit_transfer_progress(&app, &progress);

            let result = (|| {
                let entry = entry.ok_or_else(|| "已下架或版本已变更，请刷新目录".to_string())?;
                // Reuse a verified local GLB with the same digest; only fetch the network model when it changes.
                let cached_model = {
                    let _guard = STORE.lock().unwrap();
                    verified_model_in(&root, &entry.id, &entry.sha256)
                };
                let bytes = match cached_model {
                    Some(cached) => cached,
                    None => fetch_model(entry, |count| {
                        let count = count as u64;
                        progress.downloaded_bytes = progress.downloaded_bytes.saturating_add(count);
                        progress.current_downloaded_bytes = progress.current_downloaded_bytes.saturating_add(count);
                        if throttle.should_emit(progress.downloaded_bytes, Some(total_bytes)) {
                            emit_transfer_progress(&app, &progress);
                        }
                    })?,
                };
                progress.downloaded_bytes = progress.downloaded_bytes.saturating_add(entry.bytes as u64 - progress.current_downloaded_bytes.min(entry.bytes as u64));
                progress.current_downloaded_bytes = entry.bytes as u64;
                progress.stage = "installing".into();
                emit_transfer_progress(&app, &progress);
                let png = if entry.thumbnail { fetch_thumbnail(entry).ok() } else { None };
                let speech_spec = speech_catalog.as_ref().and_then(|packs| packs.get(&entry.id));
                let speech_pack = speech_spec.and_then(|spec|
                    fetch_speech_pack(&entry.id, spec).map(|data| (spec, data)).ok());
                let _guard = STORE.lock().unwrap();
                let outfits = install_entry(&root, entry, &bytes, png.as_deref())?;
                match speech_pack {
                    Some((spec, data)) => {
                        if let Err(error) = install_speech(&root, &entry.id, spec, &data) {
                            eprintln!("装扮台词包缓存失败（{}）：{}", entry.id, error);
                        }
                    }
                    None if speech_catalog.is_some() && speech_spec.is_none() => clear_speech(&root, &entry.id),
                    None => {}
                }
                publish(&app, &outfits);
                Ok::<_, String>(())
            })();
            if let Err(error) = result {
                failed.push(TransferFailure { id: target.id, error });
            }
        }
        progress.stage = "finished".into();
        progress.completed = total;
        progress.current_id = None;
        progress.current_name = None;
        progress.downloaded_bytes = progress.downloaded_bytes.min(total_bytes);
        emit_transfer_progress(&app, &progress);
        let _ = app.emit("kuro-outfit-speech", ());
        let local_speech = {
            let _guard = STORE.lock().unwrap();
            installed_speech_in(&root)
        };
        Ok(TransferResult { failed, local_speech })
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn transfer_outfit_speech(app: AppHandle, ids: Vec<String>) -> Result<SpeechTransferResult, String> {
    let mut seen = HashSet::new();
    if ids.is_empty() || ids.len() > MAX_OUTFITS || ids.iter().any(|id| !valid_id(id) || !seen.insert(id.clone())) {
        return Err("台词下载请求无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _transfer = TRANSFERS.lock().unwrap();
        let speech_catalog = read_speech_catalog(true)?;
        let name_catalog = read_catalog(false, true).ok();
        let name_for = |id: &str| -> String {
            name_catalog.as_ref().and_then(|catalog| catalog.outfits.iter().find(|item| item.id == id))
                .map(|item| item.name.clone()).unwrap_or_else(|| id.to_string())
        };
        let root = outfits_dir();
        let total = ids.len();
        let total_bytes = ids.iter().filter_map(|id| speech_catalog.get(id))
            .map(|spec| spec.bytes as u64).sum::<u64>();
        let mut progress = OutfitTransferProgress {
            stage: "downloading".into(),
            total,
            completed: 0,
            current_id: None,
            current_name: None,
            downloaded_bytes: 0,
            total_bytes,
            current_downloaded_bytes: 0,
            current_total_bytes: 0,
        };
        emit_transfer_progress(&app, &progress);
        let mut failed = Vec::new();
        for (index, id) in ids.into_iter().enumerate() {
            let spec = speech_catalog.get(&id).cloned();
            progress.completed = index;
            progress.current_id = Some(id.clone());
            progress.current_name = Some(name_for(&id));
            progress.current_downloaded_bytes = 0;
            progress.current_total_bytes = spec.as_ref().map_or(0, |s| s.bytes as u64);
            progress.stage = "downloading".into();
            emit_transfer_progress(&app, &progress);

            let result = (|| {
                let spec = spec.ok_or_else(|| "该装扮暂无专属台词包".to_string())?;
                let bytes = fetch_speech_pack(&id, &spec)?;
                progress.downloaded_bytes = progress.downloaded_bytes.saturating_add(spec.bytes as u64);
                progress.current_downloaded_bytes = spec.bytes as u64;
                progress.stage = "installing".into();
                emit_transfer_progress(&app, &progress);
                let _guard = STORE.lock().unwrap();
                install_speech(&root, &id, &spec, &bytes)?;
                Ok::<_, String>(())
            })();
            if let Err(error) = result {
                failed.push(TransferFailure { id, error });
            }
        }
        progress.stage = "finished".into();
        progress.completed = total;
        progress.current_id = None;
        progress.current_name = None;
        progress.downloaded_bytes = progress.downloaded_bytes.min(total_bytes);
        emit_transfer_progress(&app, &progress);
        let _ = app.emit("kuro-outfit-speech", ());
        let local_speech = {
            let _guard = STORE.lock().unwrap();
            installed_speech_in(&root)
        };
        Ok(SpeechTransferResult { failed, local_speech })
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) fn open_official_outfit_gallery(outfit_id: Option<String>, submit: bool) -> Result<(), String> {
    let url = match outfit_id {
        Some(id) if valid_id(&id) => format!("https://kyle-z.com/chiikawa-hachiware/outfits.html?outfit={id}"),
        Some(_) => return Err("装扮 ID 无效".into()),
        None if submit => "https://kyle-z.com/chiikawa-hachiware/outfits.html#submit-outfit".to_string(),
        None => "https://kyle-z.com/chiikawa-hachiware/outfits.html".to_string(),
    };
    updater::open_url_in_browser(&url);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn fixture(uri: Option<&str>) -> Vec<u8> {
        let mut buffer = json!({ "byteLength": 4 });
        if let Some(uri) = uri {
            buffer["uri"] = json!(uri);
        }
        let mut metadata = serde_json::to_vec(&json!({
            "asset": { "version": "2.0" }, "nodes": [{ "name": "head" }, { "name": "body" }],
            "scene": 0, "scenes": [{ "nodes": [0, 1] }],
            "buffers": [buffer],
        })).unwrap();
        while metadata.len() % 4 != 0 {
            metadata.push(b' ');
        }
        let mut bytes = b"glTF\x02\x00\x00\x00".to_vec();
        bytes.extend((32 + metadata.len() as u32).to_le_bytes());
        bytes.extend((metadata.len() as u32).to_le_bytes());
        bytes.extend(b"JSON");
        bytes.extend(metadata);
        bytes.extend(4u32.to_le_bytes());
        bytes.extend(b"BIN\0\0\0\0\0");
        bytes
    }

    fn entry(bytes: &[u8]) -> Outfit {
        Outfit {
            id: "official-test".into(),
            name: "Test outfit".into(),
            version: 1,
            rig_version: HACHIWARE_RIG_VERSION,
            thumbnail: false,
            sha256: updater::sha256_hex(bytes),
            bytes: bytes.len(),
            holiday_dates: vec![[12, 24]],
            source: None,
            author: None,
            tags: vec![],
            published_at: None,
            asset_source: None,
            license: None,
        }
    }

    #[test]
    fn catalog_rejects_untrusted_paths_and_duplicates() {
        let mut pack = entry(&fixture(None));
        pack.source = Some(OutfitSource::Official);
        pack.author = Some("桌宠原作者".into());
        pack.published_at = Some("2026-12-11".into());
        let catalog = |packs: &[Outfit]| serde_json::to_vec(&json!({
            "schemaVersion": CATALOG_SCHEMA_VERSION, "outfits": packs,
        })).unwrap();
        assert_eq!(parse_catalog(&catalog(&[pack.clone()])).unwrap().len(), 1);
        assert!(parse_catalog(&catalog(&[pack.clone(), pack.clone()])).is_err());
        let mut future = pack.clone();
        future.id = "official-future".into();
        future.rig_version += 1;
        assert_eq!(parse_catalog(&catalog(&[pack.clone(), future])).unwrap().len(), 1);
        let mut reserved = pack.clone();
        reserved.id = "classic".into();
        assert!(parse_catalog(&catalog(&[reserved])).is_err());
        pack.id = "official-../../other".into();
        assert!(parse_catalog(&catalog(&[pack])).is_err());
    }

    #[test]
    fn invalid_download_keeps_the_working_offline_model() {
        let name = format!("kurocat-outfit-test-{}-{}", std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos());
        let root = std::env::temp_dir().join(name);
        let bytes = fixture(None);
        let pack = entry(&bytes);
        assert_eq!(install_into(&root, &pack, &bytes).unwrap().len(), 1);
        assert_eq!(verified_bytes(&root, &read_entry(&root, &pack.id).unwrap()).unwrap(), bytes);
        assert_eq!(verified_model_in(&root, &pack.id, &pack.sha256).unwrap(), bytes);
        assert_eq!(verified_model_in(&root, &pack.id, &"0".repeat(64)), None);

        let external = fixture(Some("https://example.invalid/model.bin"));
        let mut invalid = entry(&external);
        invalid.version = 2;
        assert!(install_into(&root, &invalid, &external).is_err());
        assert!(install_into(&root, &pack, &bytes[..bytes.len() - 1]).is_err());
        assert_eq!(read_entry(&root, &pack.id).unwrap().version, 1);
        fs::remove_dir_all(root).unwrap();
    }

    fn temp_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!("kurocat-{label}-{}-{}",
            std::process::id(), SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()))
    }

    #[test]
    fn cached_thumbnail_requires_png_and_opt_in() {
        let root = temp_root("outfit-thumb");
        let mut pack = entry(&fixture(None));
        pack.thumbnail = true;
        let png = b"\x89PNG\r\n\x1a\nfake-payload";
        install_into(&root, &pack, &fixture(None)).unwrap();
        assert_eq!(read_thumbnail(&root, &pack.id), None);
        fs::write(thumbnail_path(&root, &pack.id), b"not-a-png").unwrap();
        assert_eq!(read_thumbnail(&root, &pack.id), None);
        install_entry(&root, &pack, &fixture(None), Some(png)).unwrap();
        assert_eq!(read_thumbnail(&root, &pack.id).as_deref(), Some(png.as_slice()));

        let mut no_thumb = pack.clone();
        no_thumb.version = 2;
        no_thumb.thumbnail = false;
        install_entry(&root, &no_thumb, &fixture(None), None).unwrap();
        assert_eq!(read_thumbnail(&root, &pack.id), None);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn market_catalog_supports_three_hundred_outfits() {
        let mut pack = entry(&fixture(None));
        pack.source = Some(OutfitSource::Community);
        pack.author = Some("Contributor".into());
        pack.published_at = Some("2026-12-12".into());
        pack.tags = vec!["配件".into()];
        let entries = (0..300).map(|index| {
            let mut item = pack.clone();
            item.id = format!("community-{index}");
            item
        }).collect::<Vec<_>>();
        let raw = serde_json::to_vec(&json!({ "schemaVersion": CATALOG_SCHEMA_VERSION, "outfits": entries })).unwrap();
        assert_eq!(parse_catalog(&raw).unwrap().len(), 300);
        let unsupported = serde_json::to_vec(&json!({ "schemaVersion": 1, "outfits": entries })).unwrap();
        assert!(parse_catalog(&unsupported).is_err());
    }

    #[test]
    fn speech_catalog_and_local_cache_are_independent_and_verified() {
        let root = temp_root("outfit-speech");
        let data_v1 = r#"{"schemaVersion":1,"scenes":[{"scene":"idle","priority":5,"cooldownSec":10,"lines":[{"text":"专属台词"}]}]}"#.as_bytes().to_vec();
        let mut data_v2 = data_v1.clone();
        data_v2.push(b' ');
        let spec_v1 = OutfitSpeech {
            version: 1,
            sha256: updater::sha256_hex(&data_v1),
            bytes: data_v1.len(),
        };
        let spec_v2 = OutfitSpeech {
            version: 2,
            sha256: updater::sha256_hex(&data_v2),
            bytes: data_v2.len(),
        };
        let raw_catalog = serde_json::to_vec(&json!({
            "schemaVersion": SPEECH_SCHEMA_VERSION,
            "packs": { "official-test": spec_v1 },
        })).unwrap();
        let parsed = parse_speech_catalog(&raw_catalog).unwrap();
        assert_eq!(parsed.get("official-test").map(|s| s.version), Some(1));

        for bad in [
            json!({ "schemaVersion": 2, "packs": {} }),
            json!({ "schemaVersion": 1, "packs": { "classic": spec_v1 } }),
            json!({ "schemaVersion": 1, "packs": { "../bad": spec_v1 } }),
            json!({ "schemaVersion": 1, "packs": { "official-test": { "version": 0, "sha256": spec_v1.sha256, "bytes": spec_v1.bytes } } }),
            json!({ "schemaVersion": 1, "packs": { "official-test": { "version": 1, "sha256": "zz", "bytes": 10 } } }),
        ] {
            assert!(parse_speech_catalog(&serde_json::to_vec(&bad).unwrap()).is_err());
        }

        assert_eq!(read_cached_speech(&root, "official-test"), None);
        install_speech(&root, "official-test", &spec_v1, &data_v1).unwrap();
        assert_eq!(read_cached_speech(&root, "official-test").unwrap(), data_v1);
        // Tampered bytes fail SHA-256 verification even with matching metadata length.
        fs::write(speech_data_path(&root, "official-test", 1), &data_v2).unwrap();
        assert_eq!(read_cached_speech(&root, "official-test"), None);

        install_speech(&root, "official-test", &spec_v1, &data_v1).unwrap();
        let mut wrong = spec_v1.clone();
        wrong.version = 3;
        assert!(install_speech(&root, "official-test", &wrong, &data_v2).is_err());
        assert_eq!(read_cached_speech(&root, "official-test").unwrap(), data_v1);

        install_speech(&root, "official-test", &spec_v2, &data_v2).unwrap();
        assert_eq!(read_cached_speech(&root, "official-test").unwrap(), data_v2);
        assert_eq!(installed_speech_in(&root).get("official-test").map(|s| s.version), Some(2));
        assert_eq!(installed_speech_in(&root).len(), 1);
        assert!(!speech_data_path(&root, "official-test", 1).exists());
        assert!(speech_data_path(&root, "official-test", 2).exists());
        clear_speech(&root, "official-test");
        assert_eq!(read_cached_speech(&root, "official-test"), None);
        assert!(!speech_meta_path(&root, "official-test").exists());
        fs::remove_dir_all(root).unwrap();
    }
}
