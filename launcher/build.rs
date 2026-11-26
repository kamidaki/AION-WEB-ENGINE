fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "windows" {
        let mut res = winres::WindowsResource::new();
        res.set_icon("app_icon.ico");
        res.set("CompanyName", "Lost Academy Group");
        res.set("FileDescription", "AION WEB PORT — Desktop Control Center & Runtime Server");
        res.set("ProductName", "AION WEB ENGINE");
        res.set("LegalCopyright", "Copyright (C) 2026 AION WEB PORT Contributors");
        res.set("ProductVersion", "1.2.4.0");
        res.set("FileVersion", "1.2.4.0");
        let _ = res.compile();
    }
}
