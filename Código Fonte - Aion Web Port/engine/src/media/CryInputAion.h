// engine-wasm/src/CryInputAion.h
// Web PAL implementation of CryEngine IInput (Keyboard + Mouse + PointerLock + Gamepad + ActionMap).
#pragma once

#include "Cry_Math.h"
#include "IInput.h"
#include <array>
#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>

namespace aion_wasm {

enum WebActionBits : uint32_t {
  ACTION_NONE         = 0,
  ACTION_MOVE_FORWARD = 1u << 0,
  ACTION_MOVE_BACK    = 1u << 1,
  ACTION_MOVE_LEFT    = 1u << 2,
  ACTION_MOVE_RIGHT   = 1u << 3,
  ACTION_JUMP         = 1u << 4,
  ACTION_ATTACK       = 1u << 5,
  ACTION_INTERACT     = 1u << 6,
  ACTION_SIT          = 1u << 7,
  ACTION_POINTER_LOCK = 1u << 8,
  ACTION_SKILL_1      = 1u << 9,
  ACTION_SKILL_2      = 1u << 10,
  ACTION_SKILL_3      = 1u << 11,
  ACTION_FLY_TOGGLE   = 1u << 12,
  ACTION_ASCEND       = 1u << 13,
  ACTION_DESCEND      = 1u << 14,
  ACTION_NEXT_TARGET  = 1u << 15,
  ACTION_MOD_SHIFT    = 1u << 16,
  ACTION_MOD_CTRL     = 1u << 17,
  ACTION_MOD_ALT      = 1u << 18,
  ACTION_SKILL_4      = 1u << 19,
  ACTION_SKILL_5      = 1u << 20,
  ACTION_SKILL_6      = 1u << 21,
  ACTION_SKILL_7      = 1u << 22,
  ACTION_SKILL_8      = 1u << 23,
  ACTION_SKILL_9      = 1u << 24,
  ACTION_SKILL_10     = 1u << 25,
  ACTION_SKILL_11     = 1u << 26,
  ACTION_SKILL_12     = 1u << 27,
  ACTION_AUTORUN      = 1u << 28
};

class CWebInput : public IInput {
public:
  CWebInput();
  virtual ~CWebInput() = default;

  // Browser DOM feeding helpers
  int DomCodeToXKey(const char* domCode) const;
  void FeedDomKey(const char* domCode, bool pressed, int modifiers);
  void FeedMouseMove(float dx, float dy, float absX, float absY);
  void FeedMouseButton(int button, bool pressed, int modifiers);
  void FeedMouseWheel(float deltaZ);
  void FeedGamepadState(float lx, float ly, float rx, float ry, uint32_t buttonsMask);

  uint32_t GetActionMask() const { return m_actionMask; }
  float GetMoveAxisX() const;
  float GetMoveAxisZ() const;
  uint32_t GetTotalEventsCount() const { return m_totalEvents; }
  const char* GetActionSummary() const;

  // IInput overrides
  void AddEventListener(IInputEventListener* pListener) override;
  void RemoveEventListener(IInputEventListener* pListener) override;
  void EnableEventPosting(bool bEnable) override { m_postingEnabled = bEnable; }
  void AddConsoleEventListener(IInputEventListener* pListener) override;
  void RemoveConsoleEventListener(IInputEventListener* pListener) override;
  void SetExclusiveListener(IInputEventListener* pListener) override { m_exclusiveListener = pListener; }
  IInputEventListener* GetExclusiveListener() override { return m_exclusiveListener; }

  void Update(bool bFocus) override;
  void ShutDown() override;
  void SetMouseExclusive(bool exclusive, void* hwnd = 0) override { m_mouseExclusive = exclusive; (void)hwnd; }
  void SetKeyboardExclusive(bool exclusive, void* hwnd = 0) override { m_kbExclusive = exclusive; (void)hwnd; }

  bool KeyDown(int p_key) override;
  bool KeyPressed(int p_key) override;
  bool KeyReleased(int p_key) override;

  bool MouseDown(int p_numButton) override;
  bool MousePressed(int p_numButton) override;
  bool MouseDblClick(int p_numButton) override { (void)p_numButton; return false; }
  bool MouseReleased(int p_numButton) override;

  float MouseGetDeltaX() override { return m_mouseDeltaX; }
  float MouseGetDeltaY() override { return m_mouseDeltaY; }
  float MouseGetDeltaZ() override { return m_mouseDeltaZ; }
  float MouseGetVScreenX() override { return m_mouseAbsX; }
  float MouseGetVScreenY() override { return m_mouseAbsY; }

  int GetKeyID(const char* sName) override;
  void EnableBufferedInput(bool bEnable) override { m_bufferedEnabled = bEnable; }
  void FeedVirtualKey(int nVirtualKey, long lParam, bool bDown) override;
  int GetBufferedKey() override { return m_bufferedKeys.empty() ? -1 : m_bufferedKeys.front(); }
  const char* GetBufferedKeyName() override;
  void PopBufferedKey() override;
  void SetMouseInertia(float inertia) override { m_mouseInertia = inertia; }

  bool JoyButtonPressed(int p_numButton) override;
  int JoyGetDir() override { return 0; }
  int JoyGetHatDir() override { return 0; }
  Vec3 JoyGetAnalog1Dir(unsigned int joystickID) const override { (void)joystickID; return Vec3(m_gpLX, m_gpLY, 0.0f); }
  Vec3 JoyGetAnalog2Dir(unsigned int joystickID) const override { (void)joystickID; return Vec3(m_gpRX, m_gpRY, 0.0f); }

  IKeyboard* GetIKeyboard() override { return nullptr; }
  IMouse* GetIMouse() override { return nullptr; }

  const char* GetKeyName(int nKey, int modifiers = 0, bool bGUI = 0) override;
  bool GetOSKeyName(int nKey, wchar_t* szwKeyName, int iBufSize) override;

  int GetKeyPressedCode() override;
  const char* GetKeyPressedName() override;
  int GetKeyDownCode() override;
  const char* GetKeyDownName() override;
  void WaitForKey() override {}

  struct IActionMapManager* CreateActionMapManager() override { return nullptr; }
  const char* GetXKeyPressedName() override { return GetKeyPressedName(); }
  void ClearKeyState() override;
  unsigned char GetKeyState(int nKey) override;

private:
  void Broadcast(const SInputEvent& ev);
  void RecomputeActionMask();

  std::unordered_map<std::string, int> m_domToXKey;
  std::unordered_map<std::string, int> m_nameToXKey;
  std::unordered_map<int, std::string> m_xkeyToName;

  std::array<uint8_t, 512> m_keyCurr{};
  std::array<uint8_t, 512> m_keyPrev{};
  std::array<uint8_t, 16> m_mouseCurr{};
  std::array<uint8_t, 16> m_mousePrev{};

  float m_mouseDeltaX = 0.0f;
  float m_mouseDeltaY = 0.0f;
  float m_mouseDeltaZ = 0.0f;
  float m_accumMouseDX = 0.0f;
  float m_accumMouseDY = 0.0f;
  float m_accumMouseDZ = 0.0f;
  float m_mouseAbsX = 0.0f;
  float m_mouseAbsY = 0.0f;
  float m_mouseInertia = 0.0f;

  float m_gpLX = 0.0f;
  float m_gpLY = 0.0f;
  float m_gpRX = 0.0f;
  float m_gpRY = 0.0f;
  uint32_t m_gpButtons = 0;

  bool m_focused = true;
  bool m_postingEnabled = true;
  bool m_bufferedEnabled = false;
  bool m_mouseExclusive = false;
  bool m_kbExclusive = false;
  uint32_t m_actionMask = 0;
  uint32_t m_totalEvents = 0;
  int m_modifiers = 0;

  std::vector<int> m_bufferedKeys;
  std::vector<IInputEventListener*> m_listeners;
  std::vector<IInputEventListener*> m_consoleListeners;
  IInputEventListener* m_exclusiveListener = nullptr;
  mutable std::string m_summaryCache;
};

CWebInput& GetGlobalInputRuntime();

} // namespace aion_wasm
