// engine-wasm/src/CryInputAion.cpp
// Web PAL CryInput IInput implementation mapping DOM Keyboard/Mouse/Gamepad events into XKEY_* & actions.

#include "CryInputAion.h"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdio>

namespace aion_wasm {

namespace {

static uint16_t LowIndex(int key) {
  return static_cast<uint16_t>(key & 0xFFFF);
}

static std::string ToLowerAscii(const char* s) {
  if (!s) return "";
  std::string out(s);
  for (char& c : out) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return out;
}

} // namespace

CWebInput::CWebInput() {
  auto reg = [&](const char* domCode, const char* cryName, int xkey) {
    if (domCode) m_domToXKey[domCode] = xkey;
    if (cryName) {
      m_nameToXKey[ToLowerAscii(cryName)] = xkey;
      m_xkeyToName[xkey] = cryName;
    }
  };

  reg("Backspace", "backspace", XKEY_BACKSPACE);
  reg("Tab", "tab", XKEY_TAB);
  reg("Enter", "return", XKEY_RETURN);
  reg("Escape", "escape", XKEY_ESCAPE);
  reg("Space", "space", XKEY_SPACE);
  reg("PageUp", "pgup", XKEY_PAGE_UP);
  reg("PageDown", "pgdn", XKEY_PAGE_DOWN);
  reg("End", "end", XKEY_END);
  reg("Home", "home", XKEY_HOME);
  reg("ArrowLeft", "left", XKEY_LEFT);
  reg("ArrowUp", "up", XKEY_UP);
  reg("ArrowRight", "right", XKEY_RIGHT);
  reg("ArrowDown", "down", XKEY_DOWN);
  reg("Insert", "insert", XKEY_INSERT);
  reg("Delete", "delete", XKEY_DELETE);

  reg("Digit0", "0", XKEY_0);
  reg("Digit1", "1", XKEY_1);
  reg("Digit2", "2", XKEY_2);
  reg("Digit3", "3", XKEY_3);
  reg("Digit4", "4", XKEY_4);
  reg("Digit5", "5", XKEY_5);
  reg("Digit6", "6", XKEY_6);
  reg("Digit7", "7", XKEY_7);
  reg("Digit8", "8", XKEY_8);
  reg("Digit9", "9", XKEY_9);

  for (int i = 0; i < 26; ++i) {
    char dom[8];
    char name[4];
    std::snprintf(dom, sizeof(dom), "Key%c", 'A' + i);
    std::snprintf(name, sizeof(name), "%c", 'a' + i);
    reg(dom, name, XKEY_A + i);
  }

  reg("ShiftLeft", "lshift", XKEY_LSHIFT);
  reg("ShiftRight", "rshift", XKEY_RSHIFT);
  reg("ControlLeft", "lctrl", XKEY_LCONTROL);
  reg("ControlRight", "rctrl", XKEY_RCONTROL);
  reg("AltLeft", "lalt", XKEY_LALT);
  reg("AltRight", "ralt", XKEY_RALT);
  reg("Minus", "minus", XKEY_MINUS);
  reg("Equal", "equals", XKEY_EQUALS);
  reg("NumLock", "numlock", XKEY_NUMLOCK);

  for (int f = 0; f < 12; ++f) {
    char dom[8];
    char name[8];
    std::snprintf(dom, sizeof(dom), "F%d", f + 1);
    std::snprintf(name, sizeof(name), "f%d", f + 1);
    reg(dom, name, XKEY_F1 + f);
  }

  m_nameToXKey["mouse1"] = XKEY_MOUSE1; m_xkeyToName[XKEY_MOUSE1] = "mouse1";
  m_nameToXKey["mouse2"] = XKEY_MOUSE2; m_xkeyToName[XKEY_MOUSE2] = "mouse2";
  m_nameToXKey["mouse3"] = XKEY_MOUSE3; m_xkeyToName[XKEY_MOUSE3] = "mouse3";
}

int CWebInput::DomCodeToXKey(const char* domCode) const {
  if (!domCode || !*domCode) return XKEY_NULL;
  auto it = m_domToXKey.find(domCode);
  if (it != m_domToXKey.end()) return it->second;
  auto itName = m_nameToXKey.find(ToLowerAscii(domCode));
  return (itName != m_nameToXKey.end()) ? itName->second : XKEY_NULL;
}

void CWebInput::RecomputeActionMask() {
  uint32_t mask = ACTION_NONE;
  if (m_keyCurr[LowIndex(XKEY_W)] || m_keyCurr[LowIndex(XKEY_UP)] || m_gpLY < -0.25f) mask |= ACTION_MOVE_FORWARD;
  if (m_keyCurr[LowIndex(XKEY_S)] || m_keyCurr[LowIndex(XKEY_DOWN)] || m_gpLY > 0.25f) mask |= ACTION_MOVE_BACK;
  if (m_keyCurr[LowIndex(XKEY_A)] || m_keyCurr[LowIndex(XKEY_LEFT)] || m_gpLX < -0.25f) mask |= ACTION_MOVE_LEFT;
  if (m_keyCurr[LowIndex(XKEY_D)] || m_keyCurr[LowIndex(XKEY_RIGHT)] || m_gpLX > 0.25f) mask |= ACTION_MOVE_RIGHT;
  if (m_keyCurr[LowIndex(XKEY_SPACE)] || (m_gpButtons & 1u)) mask |= ACTION_JUMP;
  if (m_keyCurr[LowIndex(XKEY_C)] || (m_gpButtons & 2u)) mask |= ACTION_ATTACK;
  if (m_keyCurr[LowIndex(XKEY_F)] || (m_gpButtons & 4u)) mask |= ACTION_INTERACT;
  if (m_keyCurr[LowIndex(XKEY_X)]) mask |= ACTION_SIT;
  if (m_keyCurr[LowIndex(XKEY_L)]) mask |= ACTION_POINTER_LOCK;
  if (m_keyCurr[LowIndex(XKEY_1)]) mask |= ACTION_SKILL_1;
  if (m_keyCurr[LowIndex(XKEY_2)]) mask |= ACTION_SKILL_2;
  if (m_keyCurr[LowIndex(XKEY_3)]) mask |= ACTION_SKILL_3;
  if (m_keyCurr[LowIndex(XKEY_4)]) mask |= ACTION_SKILL_4;
  if (m_keyCurr[LowIndex(XKEY_5)]) mask |= ACTION_SKILL_5;
  if (m_keyCurr[LowIndex(XKEY_6)]) mask |= ACTION_SKILL_6;
  if (m_keyCurr[LowIndex(XKEY_7)]) mask |= ACTION_SKILL_7;
  if (m_keyCurr[LowIndex(XKEY_8)]) mask |= ACTION_SKILL_8;
  if (m_keyCurr[LowIndex(XKEY_9)]) mask |= ACTION_SKILL_9;
  if (m_keyCurr[LowIndex(XKEY_0)]) mask |= ACTION_SKILL_10;
  if (m_keyCurr[LowIndex(XKEY_MINUS)]) mask |= ACTION_SKILL_11;
  if (m_keyCurr[LowIndex(XKEY_EQUALS)]) mask |= ACTION_SKILL_12;
  if (m_keyCurr[LowIndex(XKEY_PAGE_UP)] || m_keyCurr[LowIndex(XKEY_PAGE_DOWN)]) mask |= ACTION_FLY_TOGGLE;
  if (m_keyCurr[LowIndex(XKEY_R)]) mask |= ACTION_ASCEND;
  if (m_keyCurr[LowIndex(XKEY_F)]) mask |= ACTION_DESCEND;
  if (m_keyCurr[LowIndex(XKEY_TAB)]) mask |= ACTION_NEXT_TARGET;
  if (m_keyCurr[LowIndex(XKEY_NUMLOCK)]) mask |= ACTION_AUTORUN;
  if (m_keyCurr[LowIndex(XKEY_LSHIFT)] || m_keyCurr[LowIndex(XKEY_RSHIFT)] || (m_modifiers & 1)) mask |= ACTION_MOD_SHIFT;
  if (m_keyCurr[LowIndex(XKEY_LCONTROL)] || m_keyCurr[LowIndex(XKEY_RCONTROL)] || (m_modifiers & 2)) mask |= ACTION_MOD_CTRL;
  if (m_keyCurr[LowIndex(XKEY_LALT)] || m_keyCurr[LowIndex(XKEY_RALT)] || (m_modifiers & 4)) mask |= ACTION_MOD_ALT;
  m_actionMask = mask;
}

float CWebInput::GetMoveAxisX() const {
  float v = 0.0f;
  if (m_actionMask & ACTION_MOVE_LEFT) v -= 1.0f;
  if (m_actionMask & ACTION_MOVE_RIGHT) v += 1.0f;
  if (v == 0.0f && std::fabs(m_gpLX) > 0.15f) v = m_gpLX;
  return v;
}

float CWebInput::GetMoveAxisZ() const {
  float v = 0.0f;
  if (m_actionMask & ACTION_MOVE_FORWARD) v -= 1.0f;
  if (m_actionMask & ACTION_MOVE_BACK) v += 1.0f;
  if (v == 0.0f && std::fabs(m_gpLY) > 0.15f) v = m_gpLY;
  return v;
}

void CWebInput::Broadcast(const SInputEvent& ev) {
  if (!m_postingEnabled) return;
  for (auto* cl : m_consoleListeners) {
    if (cl) cl->OnInputEvent(ev);
  }
  if (m_exclusiveListener) {
    m_exclusiveListener->OnInputEvent(ev);
    return;
  }
  for (auto* l : m_listeners) {
    if (l && l->OnInputEvent(ev)) break;
  }
}

void CWebInput::FeedDomKey(const char* domCode, bool pressed, int modifiers) {
  m_modifiers = modifiers;
  const int xkey = DomCodeToXKey(domCode);
  if (xkey == XKEY_NULL) return;
  const uint16_t idx = LowIndex(xkey);
  if (idx < m_keyCurr.size()) {
    m_keyCurr[idx] = pressed ? 1 : 0;
  }
  if (pressed && m_bufferedEnabled && m_bufferedKeys.size() < 64) {
    m_bufferedKeys.push_back(xkey);
  }
  m_totalEvents++;
  RecomputeActionMask();

  SInputEvent ev;
  ev.type = pressed ? SInputEvent::KEY_PRESS : SInputEvent::KEY_RELEASE;
  ev.key = xkey;
  ev.moidifiers = modifiers;
  ev.keyname = GetKeyName(xkey);
  ev.value = pressed ? 1.0f : 0.0f;
  Broadcast(ev);
}

void CWebInput::FeedMouseMove(float dx, float dy, float absX, float absY) {
  m_accumMouseDX += dx;
  m_accumMouseDY += dy;
  m_mouseAbsX = absX;
  m_mouseAbsY = absY;
  m_totalEvents++;

  SInputEvent ev;
  ev.type = SInputEvent::MOUSE_MOVE;
  ev.key = XKEY_MAXIS_X;
  ev.value = dx;
  Broadcast(ev);
}

void CWebInput::FeedMouseButton(int button, bool pressed, int modifiers) {
  m_modifiers = modifiers;
  if (button >= 0 && button < static_cast<int>(m_mouseCurr.size())) {
    m_mouseCurr[button] = pressed ? 1 : 0;
  }
  m_totalEvents++;

  SInputEvent ev;
  ev.type = pressed ? SInputEvent::KEY_PRESS : SInputEvent::KEY_RELEASE;
  ev.key = (button == 0) ? XKEY_MOUSE1 : (button == 1 ? XKEY_MOUSE3 : XKEY_MOUSE2);
  ev.moidifiers = modifiers;
  ev.keyname = GetKeyName(ev.key);
  ev.value = pressed ? 1.0f : 0.0f;
  Broadcast(ev);
}

void CWebInput::FeedMouseWheel(float deltaZ) {
  m_accumMouseDZ += deltaZ;
  m_totalEvents++;
}

void CWebInput::FeedGamepadState(float lx, float ly, float rx, float ry, uint32_t buttonsMask) {
  m_gpLX = lx;
  m_gpLY = ly;
  m_gpRX = rx;
  m_gpRY = ry;
  m_gpButtons = buttonsMask;
  RecomputeActionMask();
}

void CWebInput::Update(bool bFocus) {
  m_focused = bFocus;
  if (!bFocus) {
    ClearKeyState();
    return;
  }
  m_mouseDeltaX = m_accumMouseDX;
  m_mouseDeltaY = m_accumMouseDY;
  m_mouseDeltaZ = m_accumMouseDZ;
  m_accumMouseDX = 0.0f;
  m_accumMouseDY = 0.0f;
  m_accumMouseDZ = 0.0f;
  m_keyPrev = m_keyCurr;
  m_mousePrev = m_mouseCurr;
}

void CWebInput::ShutDown() {
  ClearKeyState();
  m_listeners.clear();
  m_consoleListeners.clear();
  m_exclusiveListener = nullptr;
}

void CWebInput::ClearKeyState() {
  m_keyCurr.fill(0);
  m_keyPrev.fill(0);
  m_mouseCurr.fill(0);
  m_mousePrev.fill(0);
  m_accumMouseDX = m_accumMouseDY = m_accumMouseDZ = 0.0f;
  m_mouseDeltaX = m_mouseDeltaY = m_mouseDeltaZ = 0.0f;
  m_gpLX = m_gpLY = m_gpRX = m_gpRY = 0.0f;
  m_gpButtons = 0;
  m_actionMask = ACTION_NONE;
}

bool CWebInput::KeyDown(int p_key) {
  const uint16_t idx = LowIndex(p_key);
  return idx < m_keyCurr.size() && m_keyCurr[idx] != 0;
}

bool CWebInput::KeyPressed(int p_key) {
  const uint16_t idx = LowIndex(p_key);
  return idx < m_keyCurr.size() && m_keyCurr[idx] != 0 && m_keyPrev[idx] == 0;
}

bool CWebInput::KeyReleased(int p_key) {
  const uint16_t idx = LowIndex(p_key);
  return idx < m_keyCurr.size() && m_keyCurr[idx] == 0 && m_keyPrev[idx] != 0;
}

bool CWebInput::MouseDown(int p_numButton) {
  return p_numButton >= 0 && p_numButton < static_cast<int>(m_mouseCurr.size()) && m_mouseCurr[p_numButton] != 0;
}

bool CWebInput::MousePressed(int p_numButton) {
  return p_numButton >= 0 && p_numButton < static_cast<int>(m_mouseCurr.size()) && m_mouseCurr[p_numButton] != 0 && m_mousePrev[p_numButton] == 0;
}

bool CWebInput::MouseReleased(int p_numButton) {
  return p_numButton >= 0 && p_numButton < static_cast<int>(m_mouseCurr.size()) && m_mouseCurr[p_numButton] == 0 && m_mousePrev[p_numButton] != 0;
}

int CWebInput::GetKeyID(const char* sName) {
  return DomCodeToXKey(sName);
}

void CWebInput::FeedVirtualKey(int nVirtualKey, long lParam, bool bDown) {
  (void)lParam;
  const uint16_t idx = LowIndex(nVirtualKey);
  if (idx < m_keyCurr.size()) m_keyCurr[idx] = bDown ? 1 : 0;
  RecomputeActionMask();
}

const char* CWebInput::GetBufferedKeyName() {
  return GetKeyName(GetBufferedKey());
}

void CWebInput::PopBufferedKey() {
  if (!m_bufferedKeys.empty()) m_bufferedKeys.erase(m_bufferedKeys.begin());
}

bool CWebInput::JoyButtonPressed(int p_numButton) {
  if (p_numButton < 0 || p_numButton >= 32) return false;
  return (m_gpButtons & (1u << p_numButton)) != 0;
}

const char* CWebInput::GetKeyName(int nKey, int modifiers, bool bGUI) {
  (void)modifiers;
  (void)bGUI;
  auto it = m_xkeyToName.find(nKey);
  return (it != m_xkeyToName.end()) ? it->second.c_str() : "";
}

bool CWebInput::GetOSKeyName(int nKey, wchar_t* szwKeyName, int iBufSize) {
  if (!szwKeyName || iBufSize <= 0) return false;
  const char* name = GetKeyName(nKey);
  int i = 0;
  while (name[i] && i + 1 < iBufSize) {
    szwKeyName[i] = static_cast<wchar_t>(name[i]);
    ++i;
  }
  szwKeyName[i] = L'\0';
  return i > 0;
}

int CWebInput::GetKeyPressedCode() {
  for (size_t i = 1; i < m_keyCurr.size(); ++i) {
    if (m_keyCurr[i] && !m_keyPrev[i]) return static_cast<int>(i);
  }
  return XKEY_NULL;
}

const char* CWebInput::GetKeyPressedName() {
  return GetKeyName(GetKeyPressedCode());
}

int CWebInput::GetKeyDownCode() {
  for (size_t i = 1; i < m_keyCurr.size(); ++i) {
    if (m_keyCurr[i]) return static_cast<int>(i);
  }
  return XKEY_NULL;
}

const char* CWebInput::GetKeyDownName() {
  return GetKeyName(GetKeyDownCode());
}

unsigned char CWebInput::GetKeyState(int nKey) {
  return KeyDown(nKey) ? 0x80 : 0;
}

void CWebInput::AddEventListener(IInputEventListener* pListener) {
  if (!pListener) return;
  if (std::find(m_listeners.begin(), m_listeners.end(), pListener) == m_listeners.end()) {
    m_listeners.push_back(pListener);
  }
}

void CWebInput::RemoveEventListener(IInputEventListener* pListener) {
  m_listeners.erase(std::remove(m_listeners.begin(), m_listeners.end(), pListener), m_listeners.end());
}

void CWebInput::AddConsoleEventListener(IInputEventListener* pListener) {
  if (!pListener) return;
  if (std::find(m_consoleListeners.begin(), m_consoleListeners.end(), pListener) == m_consoleListeners.end()) {
    m_consoleListeners.push_back(pListener);
  }
}

void CWebInput::RemoveConsoleEventListener(IInputEventListener* pListener) {
  m_consoleListeners.erase(std::remove(m_consoleListeners.begin(), m_consoleListeners.end(), pListener), m_consoleListeners.end());
}

const char* CWebInput::GetActionSummary() const {
  m_summaryCache.clear();
  auto append = [&](const char* name) {
    if (!m_summaryCache.empty()) m_summaryCache += '+';
    m_summaryCache += name;
  };
  if (m_actionMask & ACTION_MOVE_FORWARD) append("FWD");
  if (m_actionMask & ACTION_MOVE_BACK) append("BACK");
  if (m_actionMask & ACTION_MOVE_LEFT) append("LEFT");
  if (m_actionMask & ACTION_MOVE_RIGHT) append("RIGHT");
  if (m_actionMask & ACTION_JUMP) append("JUMP");
  if (m_actionMask & ACTION_ATTACK) append("ATK");
  if (m_actionMask & ACTION_INTERACT) append("USE");
  if (m_actionMask & ACTION_SIT) append("SIT");
  if (m_summaryCache.empty()) m_summaryCache = "IDLE";
  return m_summaryCache.c_str();
}

CWebInput& GetGlobalInputRuntime() {
  static CWebInput g_input;
  return g_input;
}

} // namespace aion_wasm
