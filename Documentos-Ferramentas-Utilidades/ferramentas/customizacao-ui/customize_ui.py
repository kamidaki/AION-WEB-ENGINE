# customizacao-ui/customize_ui.py
# Aion Classic 5.0 — UI Customization & Packaging Pipeline
# Handles UTF-16 with BOM XML manipulation and ZIP/PAK creation
# Fully validates XML tree integrity after transformations

import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

def get_paths():
    client_path = None
    if len(sys.argv) > 1 and not sys.argv[1].startswith("--"):
        client_path = sys.argv[1]
    elif "AION_CLIENT_PATH" in os.environ:
        client_path = os.environ["AION_CLIENT_PATH"]
    else:
        raise RuntimeError("AION_CLIENT_PATH environment variable is not set. Please provide client path as argument or set AION_CLIENT_PATH.")

    ui_root = os.path.join(client_path, "l10n", "BRA", "Data", "z_UI_WebPort")
    pak_target = os.path.join(client_path, "l10n", "BRA", "Data", "z_UI_WebPort.pak")
    return ui_root, pak_target

UI_ROOT, PAK_TARGET = get_paths()

def read_xml(path):
    with open(path, 'r', encoding='utf-16') as f:
        return f.read()

def write_xml(path, content):
    # Validate XML before writing to prevent syntax corruption
    try:
        ET.fromstring(content)
    except Exception as e:
        raise ValueError(f"XML Validation Error in {path}: {e}")

    with open(path, 'w', encoding='utf-16') as f:
        f.write(content)

def customize_serverselect():
    path = os.path.join(UI_ROOT, "ui", "ui_serverselect.xml")
    content = read_xml(path)

    # 1. Expand container height for 3 servers vertically without internal scroll
    content = re.sub(
        r'<Widget name="server_container" h_pos_align="center" type="container" frame="[^"]*"',
        r'<Widget name="server_container" h_pos_align="center" type="container" frame="695,240,530,510"',
        content
    )
    content = re.sub(
        r'<Widget valign="top" padding="0,8" h_pos_align="proportion" frame="0,0,520,310"[^>]*name="server_list_bg"[^>]*>',
        r'<Widget valign="top" padding="0,8" h_pos_align="proportion" frame="0,0,530,510" type="static" font_size="-15" halign="center" flag="visible" text="STR_LOBBY_SELECT__SERVER_LIST" text_color="0.6902,0.7922,0.8824,1.0" name="server_list_bg" font="v3_quest_title" color="0.6902,0.7922,0.8824,1.0" v_pos_align="proportion">',
        content
    )
    # Move status footer to bottom
    content = re.sub(
        r'<Widget name="server_status_container" h_pos_align="center" type="container" frame="[^"]*"',
        r'<Widget name="server_status_container" h_pos_align="center" type="container" frame="4,472,522,32"',
        content
    )
    # Expand grids - replace entire opening tag to avoid duplicate attributes
    content = re.sub(
        r'<Widget[^>]*name="main_grid"[^>]*>',
        r'<Widget fit_item_size="False" h_pos_align="proportion" type="grid" frame="3,37,524,430" drag_block_separator="true" item_halign="left" scroll_type="auto" skin_type="shop" direction_size="1" elastic_grid_max_rect="0,0,320,320" item_spacing="1,6" flag="vscroll" fixed_item_size="True" can_click_item="True" name="main_grid" elastic_grid_size="False" item_padding="2,2" direction_type="vertical" inner_scroll="False" v_pos_align="proportion">',
        content
    )
    content = re.sub(
        r'<Widget[^>]*name="serverList_origin"[^>]*>',
        r'<Widget h_pos_align="proportion" type="container" frame="3,36,524,430" drag_block_separator="True" item_halign="left" scroll_type="auto" direction_size="1" elastic_grid_max_rect="0,0,320,320" flag="vscroll" item_spacing="1,6" fixed_item_size="True" can_click_item="True" name="serverList_origin" elastic_grid_size="True" item_padding="2,2" direction_type="vertical" v_pos_align="proportion">',
        content
    )
    content = re.sub(
        r'<Widget[^>]*name="server_grid"[^>]*>',
        r'<Widget fit_item_size="False" h_pos_align="proportion" type="grid" frame="0,0,524,430" drag_block_separator="true" item_halign="left" scroll_type="auto" skin_type="shop" direction_size="1" elastic_grid_max_rect="0,0,320,320" item_spacing="1,6" flag="vscroll" fixed_item_size="True" can_click_item="True" name="server_grid" elastic_grid_size="False" item_padding="2,2" direction_type="vertical" inner_scroll="False" v_pos_align="proportion">',
        content
    )

    # 2. Remove EXIT button and quit label in server_left_btn
    content = re.sub(
        r'<Widget [^>]*action="quit_login"[^>]*name="quit_button"[^>]*>[\s\S]*?</Widget>\s*<Widget [^>]*name="create_exit_txt"[^>]*>[\s\S]*?</Widget>',
        r'<!-- EXIT button removed for WebPort -->',
        content
    )

    # 3. Disarm action="quit_login" from security_button (match regardless of attribute order)
    content = re.sub(
        r'<Widget\s+([^>]*name="security_button"[^>]*?)action="quit_login"([^>]*>)',
        r'<Widget \1action=""\2',
        content
    )
    content = re.sub(
        r'<Widget\s+([^>]*?)action="quit_login"([^>]*name="security_button"[^>]*>)',
        r'<Widget \1action=""\2',
        content
    )

    write_xml(path, content)
    print("[OK] Customized ui_serverselect.xml (3 servers vertical column, enlarged container, exit button and action removed, valid XML)")

def customize_game_settings():
    path = os.path.join(UI_ROOT, "ui", "game", "global_option_dialog.xml")
    content = read_xml(path)

    # 1. Remove Graphics tabbutton (btn_option_1) and redistribute remaining 3 tabbuttons (232px each)
    content = re.sub(
        r'<Widget text="STR_GLOBAL_OPTION_DIALOG__TABFRAME_OPTION_BUTTON_OPTION_0" type="tabbutton" frame="[^"]*"',
        r'<Widget text="STR_GLOBAL_OPTION_DIALOG__TABFRAME_OPTION_BUTTON_OPTION_0" type="tabbutton" frame="0,0,232,26"',
        content
    )
    content = re.sub(
        r'<Widget text="STR_GLOBAL_OPTION_DIALOG__TABFRAME_OPTION_BUTTON_OPTION_1" type="tabbutton"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Video Tab Button removed for WebPort -->',
        content
    )
    content = re.sub(
        r'<Widget text="STR_GLOBAL_OPTION_DIALOG__TABFRAME_OPTION_BUTTON_OPTION_2" type="tabbutton" frame="[^"]*"',
        r'<Widget text="STR_GLOBAL_OPTION_DIALOG__TABFRAME_OPTION_BUTTON_OPTION_2" type="tabbutton" frame="232,0,232,26"',
        content
    )
    content = re.sub(
        r'<Widget text="STR_GLOBAL_OPTION_DIALOG__TABFRAME_OPTION_BUTTON_OPTION_3" type="tabbutton" frame="[^"]*"',
        r'<Widget text="STR_GLOBAL_OPTION_DIALOG__TABFRAME_OPTION_BUTTON_OPTION_3" type="tabbutton" frame="464,0,232,26"',
        content
    )

    # 2. Remove video tabpage (<Widget group="video" ...)
    content = re.sub(
        r'<Widget group="video" h_pos_align="proportion" type="tabpage"[\s\S]*?</Widget>\s*(?=<Widget group="sound")',
        r'<!-- Video Options Tab Page removed for WebPort -->\n    ',
        content
    )

    # 3. Remove "Play Game Audio in Background" option
    content = re.sub(
        r'<Widget [^>]*STR_GLOBAL_OPTION_DIALOG__TABFRAME_OPTION_SOUND_ALWAYS_PLAY[^>]*>[\s\S]*?</Widget>',
        r'<!-- Audio always play in background removed for WebPort -->',
        content
    )

    write_xml(path, content)
    print("[OK] Customized global_option_dialog.xml (Graphics tab removed, audio background option removed, tabs rebalanced)")

def customize_profile_dialog():
    path = os.path.join(UI_ROOT, "ui", "game", "v3_player_info_dialog.xml")
    content = read_xml(path)

    # 1. Remove Account Info tabbutton (tabbtn_account_info) and rebalance remaining 4 visible tabs
    # Container width is 672px. Visible tabs: tabbtn_info, tabbtn_stigma, tabbtn_abyss, tabbtn_title.
    # 672 / 4 = 168px each, leaving ZERO gap!
    content = re.sub(r'<Widget text="STR_PLAYER_INFO_DIALOG__INFO" type="tabbutton" frame="[^"]*"', r'<Widget text="STR_PLAYER_INFO_DIALOG__INFO" type="tabbutton" frame="0,0,168,26"', content)
    content = re.sub(r'<Widget text="STR_PLAYER_INFO_DIALOG__STIGMA" type="tabbutton" frame="[^"]*"', r'<Widget text="STR_PLAYER_INFO_DIALOG__STIGMA" type="tabbutton" frame="168,0,168,26"', content)
    content = re.sub(r'<Widget text="STR_PLAYER_INFO_DIALOG__ABYSS" type="tabbutton" frame="[^"]*"', r'<Widget text="STR_PLAYER_INFO_DIALOG__ABYSS" type="tabbutton" frame="336,0,168,26"', content)
    content = re.sub(r'<Widget text="STR_PLAYER_INFO_DIALOG__TITLE" type="tabbutton" frame="[^"]*"', r'<Widget text="STR_PLAYER_INFO_DIALOG__TITLE" type="tabbutton" frame="504,0,168,26"', content)

    # Remove tabbtn_account_info
    content = re.sub(
        r'<Widget text="STR_PLAYER_INFO_DIALOG__PAYMENT" type="tabbutton"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Account Information Tab removed for WebPort -->',
        content
    )

    # 2. Remove tabpage_account_info
    content = re.sub(
        r'<Widget name="tabpage_account_info"[\s\S]*?</Widget>\s*(?=</Widget>\s*<Widget name="tab_info_other")',
        r'<!-- tabpage_account_info removed for WebPort -->\n  ',
        content
    )

    write_xml(path, content)
    print("[OK] Customized v3_player_info_dialog.xml (Account Information column removed, 4 visible tabs rebalanced to 168px with zero gap)")

def customize_social_dialog():
    path = os.path.join(UI_ROOT, "ui", "game", "who_dialog.xml")
    content = read_xml(path)

    # 1. Remove Search tabbutton and split width (332px each) between Buddy and Block
    content = re.sub(r'<Widget text="STR_WHO_DIALOG__BUDDY" type="tabbutton" frame="[^"]*"', r'<Widget text="STR_WHO_DIALOG__BUDDY" type="tabbutton" frame="0,0,332,26"', content)
    content = re.sub(
        r'<Widget text="STR_WHO_DIALOG__SEARCH" type="tabbutton"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Search Tab removed for WebPort -->',
        content
    )
    content = re.sub(r'<Widget text="STR_WHO_DIALOG__BLOCK" type="tabbutton" frame="[^"]*"', r'<Widget text="STR_WHO_DIALOG__BLOCK" type="tabbutton" frame="332,0,332,26"', content)

    # 2. Remove page_search
    content = re.sub(
        r'<Widget name="page_search"[\s\S]*?</Widget>\s*(?=<Widget name="page_block")',
        r'<!-- page_search removed for WebPort -->\n    ',
        content
    )

    write_xml(path, content)
    print("[OK] Customized who_dialog.xml (Search removed, Buddy and Block rebalanced to 332px each)")

def customize_system_menu():
    path = os.path.join(UI_ROOT, "ui", "game", "system_menu_dialog.xml")
    content = read_xml(path)

    # Hide menu_hud (Edit HUD affects global CryEngine settings) and menu_ratio (Resolution)
    content = re.sub(
        r'<Widget type="button" frame="478,37,114,100" preset="v3_gamemenu_btn" name="menu_hud">',
        r'<Widget type="button" frame="478,37,114,100" preset="v3_gamemenu_btn" name="menu_hud" flag="not_visible">',
        content
    )
    content = re.sub(
        r'<Widget type="button" frame="596,37,114,100" preset="v3_gamemenu_btn" name="menu_ratio">',
        r'<Widget type="button" frame="596,37,114,100" preset="v3_gamemenu_btn" name="menu_ratio" flag="not_visible">',
        content
    )

    write_xml(path, content)
    print("[OK] Customized system_menu_dialog.xml (menu_hud and menu_ratio hidden for WebPort)")

def remove_exit_buttons():
    # 1. UI_Login.xml
    login_path = os.path.join(UI_ROOT, "ui", "UI_Login.xml")
    c_login = read_xml(login_path)
    c_login = re.sub(
        r'<Widget [^>]*action="Quit-Yes"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Exit button removed for WebPort -->',
        c_login
    )
    write_xml(login_path, c_login)

    # 2. UI_Select.xml
    sel_path = os.path.join(UI_ROOT, "ui", "UI_Select.xml")
    c_sel = read_xml(sel_path)
    c_sel = re.sub(
        r'<Widget [^>]*action="quit_login"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Exit button removed for WebPort -->',
        c_sel
    )
    # Remove orphan exit label
    c_sel = re.sub(
        r'<Widget [^>]*name="create_exit_txt"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Exit label removed for WebPort -->',
        c_sel
    )
    write_xml(sel_path, c_sel)

    # 3. UI_Create.xml
    create_path = os.path.join(UI_ROOT, "ui", "UI_Create.xml")
    c_create = read_xml(create_path)
    c_create = re.sub(
        r'<Widget [^>]*action="quit_login"[^>]*name="quit_button"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Exit button removed for WebPort -->',
        c_create
    )
    # Remove orphan exit label
    c_create = re.sub(
        r'<Widget [^>]*name="Create_exit_txt"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Exit label removed for WebPort -->',
        c_create
    )
    # Disarm gender selection button that had action="quit_login" in Korean template
    c_create = re.sub(
        r'<Widget\s+([^>]*name="Lobby_men_button"[^>]*?)action="quit_login"([^>]*>)',
        r'<Widget \1action="sel_male"\2',
        c_create
    )
    c_create = re.sub(
        r'<Widget\s+([^>]*?)action="quit_login"([^>]*name="Lobby_men_button"[^>]*>)',
        r'<Widget \1action="sel_male"\2',
        c_create
    )
    write_xml(create_path, c_create)

    # 4. ui_customizing.xml
    custom_path = os.path.join(UI_ROOT, "ui", "ui_customizing.xml")
    c_custom = read_xml(custom_path)
    c_custom = re.sub(
        r'<Widget [^>]*action="quit_login"[^>]*name="quit_button"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Exit button removed for WebPort -->',
        c_custom
    )
    # Remove orphan exit label
    c_custom = re.sub(
        r'<Widget [^>]*name="Create_exit_txt"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Exit label removed for WebPort -->',
        c_custom
    )
    write_xml(custom_path, c_custom)

    # 5. UI_UserAgreement.xml
    agree_path = os.path.join(UI_ROOT, "ui", "UI_UserAgreement.xml")
    c_agree = read_xml(agree_path)
    c_agree = re.sub(
        r'<Widget [^>]*action="Quit-Yes"[^>]*>[\s\S]*?</Widget>',
        r'<!-- Exit button removed for WebPort -->',
        c_agree
    )
    write_xml(agree_path, c_agree)

    # 6. select_char_dialog.xml
    sc_path = os.path.join(UI_ROOT, "ui", "game", "select_char_dialog.xml")
    if os.path.exists(sc_path):
        c_sc = read_xml(sc_path)
        c_sc = re.sub(r'<Widget [^>]*action="quit_login"[^>]*>[\s\S]*?</Widget>', r'<!-- Exit removed -->', c_sc)
        write_xml(sc_path, c_sc)

    # 7. select_char_dialog_new.xml
    scn_path = os.path.join(UI_ROOT, "ui", "game", "select_char_dialog_new.xml")
    if os.path.exists(scn_path):
        c_scn = read_xml(scn_path)
        c_scn = re.sub(r'<Widget [^>]*action="quit_login"[^>]*>[\s\S]*?</Widget>', r'<!-- Exit removed -->', c_scn)
        write_xml(scn_path, c_scn)

    print("[OK] Removed EXIT buttons and orphan labels from UI_Login, UI_Select, UI_Create, ui_customizing, UI_UserAgreement, select_char_dialog")

def build_pak_file():
    pak_target = PAK_TARGET
    folders = ["fonts", "strings", "ui"]

    print(f"Building PAK file: {pak_target}")
    with zipfile.ZipFile(pak_target, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for folder in folders:
            folder_path = os.path.join(UI_ROOT, folder)
            if not os.path.exists(folder_path):
                continue
            for root, dirs, files in os.walk(folder_path):
                for f in files:
                    fp = os.path.join(root, f)
                    rel = os.path.relpath(fp, UI_ROOT).replace('\\', '/')
                    z.write(fp, arcname=rel)

    size = os.path.getsize(pak_target)
    print(f"[OK] Generated {pak_target} ({size} bytes)")

def main():
    print("=== AION CLASSIC UI CUSTOMIZATION & PACKAGING ===")
    customize_serverselect()
    customize_game_settings()
    customize_profile_dialog()
    customize_social_dialog()
    customize_system_menu()
    remove_exit_buttons()
    build_pak_file()
    print("=== UI CUSTOMIZATION COMPLETE ===")

if __name__ == "__main__":
    main()
