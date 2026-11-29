fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "windows" {
        let mut res = winres::WindowsResource::new();
        res.set_icon("app_icon.ico");
        res.set("CompanyName", "Lost Academy Group");
        res.set("FileDescription", "AION WEB ENGINE — Desktop Control Center & Runtime Server");
        res.set("ProductName", "AION WEB ENGINE");
        res.set("LegalCopyright", "Copyright (C) 2026 Lost Academy Group");
        res.set("ProductVersion", "1.2.9.0");
        res.set("FileVersion", "1.2.9.0");
        let _ = res.compile();
    }
}
