// launcher/src/client_profiles.rs
// Dynamic multi-client profile detection and launcher configuration for AION WEB ENGINE
// Seamlessly supports Aion Classic and Aion 4.8 (Lost Academy)

use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ClientVersion {
    Classic,
    Aion48LostAcademy,
    GenericAion,
    Unknown(String),
}

impl ClientVersion {
    pub fn profile_id(&self) -> &'static str {
        match self {
            Self::Classic => "aion-classic-5.0",
            Self::Aion48LostAcademy => "aion-4.8-lostacademy",
            Self::GenericAion => "aion-generic",
            Self::Unknown(_) => "aion-generic",
        }
    }

    pub fn display_name(&self) -> &'static str {
        match self {
            Self::Classic => "AION Classic (Adapter Win32/x64)",
            Self::Aion48LostAcademy => "AION 4.8 (Retail / Lost Academy Adapter)",
            Self::GenericAion => "AION Genérico (Adaptador VFS Dinâmico)",
            Self::Unknown(_) => "Cliente AION Personalizado",
        }
    }

    pub fn short_name(&self) -> &'static str {
        match self {
            Self::Classic => "Classic",
            Self::Aion48LostAcademy => "Aion 4.8",
            Self::GenericAion => "AION VFS",
            Self::Unknown(_) => "Personalizado",
        }
    }
}

#[derive(Debug, Clone)]
pub struct AionClientProfile {
    pub version: ClientVersion,
    pub root_path: PathBuf,
    pub binary_rel_path: String,
    pub binary_name: String,
    pub primary_process_name: String,
    pub default_start_args: String,
    pub is_64bit: bool,
    pub has_version_dll: bool,
    pub has_dxvk: bool,
}

impl AionClientProfile {
    pub fn full_binary_path(&self) -> PathBuf {
        self.root_path.join(&self.binary_rel_path)
    }

    pub fn binary_exists(&self) -> bool {
        !self.binary_rel_path.is_empty() && self.full_binary_path().exists()
    }

    pub fn build_client_args(&self, server_ip: &str, login_port: &str) -> String {
        match self.version {
            ClientVersion::Aion48LostAcademy => format!(
                "{} -ip:{} -port:{} -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop",
                self.binary_rel_path, server_ip, login_port
            ),
            ClientVersion::Classic => format!(
                "{} -ip:{} -port:{} -lang:BRA -cc:2 -dss -dce -probability -multithread",
                self.binary_rel_path, server_ip, login_port
            ),
            ClientVersion::GenericAion | ClientVersion::Unknown(_) => {
                if self.binary_rel_path.is_empty() {
                    format!("-ip:{} -port:{} -lang:BRA", server_ip, login_port)
                } else {
                    format!("{} -ip:{} -port:{} -lang:BRA", self.binary_rel_path, server_ip, login_port)
                }
            }
        }
    }
}

/// Dynamically detects whether a given path is an authentic Aion Classic or Aion 4.8 installation
pub fn detect_client_profile(path: &Path) -> Option<AionClientProfile> {
    if !path.exists() || !path.is_dir() {
        return None;
    }

    let (effective_root, sub_lost) = if path.file_name().and_then(|n| n.to_str()).map(|n| n.eq_ignore_ascii_case("lostacademy")).unwrap_or(false)
        && (path.join("LostAcademy.bin").exists() || path.join("version.dll").exists())
    {
        (path.parent().unwrap_or(path), true)
    } else if path.join("LostAcademy.bin").exists() {
        (path.parent().unwrap_or(path), true)
    } else if (path.file_name().and_then(|n| n.to_str()).map(|n| n.eq_ignore_ascii_case("bin64") || n.eq_ignore_ascii_case("bin32")).unwrap_or(false))
        && path.join("Aion.bin").exists()
    {
        (path.parent().unwrap_or(path), false)
    } else {
        (path, false)
    };

    // 1. Check for Aion 4.8 (Lost Academy)
    // Structure: LostAcademy/LostAcademy.bin, dxvk.conf, Pub.key, LostAcademy/version.dll
    let lost_academy_bin = effective_root.join("LostAcademy").join("LostAcademy.bin");
    let lost_academy_dll = effective_root.join("LostAcademy").join("version.dll");
    let dxvk_conf = effective_root.join("dxvk.conf");

    if lost_academy_bin.exists() || (effective_root.join("LostAcademy").exists() && lost_academy_dll.exists()) || sub_lost {
        return Some(AionClientProfile {
            version: ClientVersion::Aion48LostAcademy,
            root_path: effective_root.to_path_buf(),
            binary_rel_path: "LostAcademy\\LostAcademy.bin".to_string(),
            binary_name: "LostAcademy.bin".to_string(),
            primary_process_name: "LostAcademy.bin".to_string(),
            default_start_args: "-ip:127.0.0.1 -port:2120 -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop -webPort".to_string(),
            is_64bit: true,
            has_version_dll: lost_academy_dll.exists() || path.join("version.dll").exists(),
            has_dxvk: dxvk_conf.exists() || path.join("dxvk.conf").exists(),
        });
    }

    let path = effective_root;

    // 2. Check for Aion Classic
    // Structure: bin64/Aion.bin (or bin32/Aion.bin)
    let bin64_aion = path.join("bin64").join("Aion.bin");
    let bin32_aion = path.join("bin32").join("Aion.bin");

    if bin64_aion.exists() {
        let version_dll = path.join("bin64").join("version.dll");
        return Some(AionClientProfile {
            version: ClientVersion::Classic,
            root_path: path.to_path_buf(),
            binary_rel_path: "bin64\\Aion.bin".to_string(),
            binary_name: "Aion.bin".to_string(),
            primary_process_name: "Aion.bin".to_string(),
            default_start_args: "-ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort".to_string(),
            is_64bit: true,
            has_version_dll: version_dll.exists(),
            has_dxvk: false,
        });
    }

    if bin32_aion.exists() {
        let version_dll = path.join("bin32").join("version.dll");
        return Some(AionClientProfile {
            version: ClientVersion::Classic,
            root_path: path.to_path_buf(),
            binary_rel_path: "bin32\\Aion.bin".to_string(),
            binary_name: "Aion.bin".to_string(),
            primary_process_name: "Aion.bin".to_string(),
            default_start_args: "-ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread".to_string(),
            is_64bit: false,
            has_version_dll: version_dll.exists(),
            has_dxvk: false,
        });
    }

    // 3. Fallback adapter for extracted Web VFS client directories (Data + Levels/L10N without Win32 exe)
    let has_data = path.join("Data").exists() || path.join("data").exists();
    let has_levels = path.join("Levels").exists() || path.join("levels").exists();
    let has_l10n = path.join("L10N").exists() || path.join("l10n").exists();
    if has_data && (has_levels || has_l10n) {
        return Some(AionClientProfile {
            version: ClientVersion::GenericAion,
            root_path: path.to_path_buf(),
            binary_rel_path: String::new(),
            binary_name: String::new(),
            primary_process_name: "Aion.bin".to_string(),
            default_start_args: "-ip:127.0.0.1 -port:2106 -lang:BRA".to_string(),
            is_64bit: true,
            has_version_dll: false,
            has_dxvk: false,
        });
    }

    None
}

/// Dynamically searches known drive letters and common directory structures for an authentic Aion client
pub fn find_first_valid_client_path() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    for d in ["I:\\", "D:\\", "C:\\", "E:\\"] {
        candidates.push(PathBuf::from(d).join("GameForge").join("Aion Classic 5.0"));
        candidates.push(PathBuf::from(d).join("Aion Live Clássico - América do Sul"));
        candidates.push(PathBuf::from(d).join("Aion Live Clássico - América do Sul").join("LostAcademy"));
        candidates.push(PathBuf::from(d).join("LostAcademy"));
        candidates.push(PathBuf::from(d).join("Program Files (x86)").join("GameForge").join("Aion Classic 5.0"));
        candidates.push(PathBuf::from(d).join("Gameforge").join("Aion Classic"));
        candidates.push(PathBuf::from(d).join("Program Files (x86)").join("Gameforge").join("aionclassic"));
        candidates.push(PathBuf::from(d).join("Gameforge").join("aionclassic"));
    }
    for c in candidates {
        if c.exists() && detect_client_profile(&c).is_some() {
            return Some(c);
        }
    }
    None
}

/// Returns true if a given process image name belongs to any supported Aion client engine
pub fn is_aion_process_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower == "aion.bin" || lower == "lostacademy.bin" || lower == "aion.exe" || lower == "lostacademy.exe"
}

/// List of all executable image names to safely terminate on shutdown or restart
pub const AION_CLIENT_PROCESS_NAMES: &[&str] = &["aion.bin", "lostacademy.bin", "Aion.bin", "LostAcademy.bin"];

