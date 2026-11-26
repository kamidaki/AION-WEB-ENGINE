#ifndef _AION_WASM_PAL_VALIDATOR_H_
#define _AION_WASM_PAL_VALIDATOR_H_

#include <ISystem.h>
#include <ILog.h>
#include <IValidator.h>

struct SDefaultValidator : public IValidator
{
  ISystem* m_pSystem;
  explicit SDefaultValidator(ISystem* system) : m_pSystem(system) {}
  virtual void Report(SValidatorRecord& record)
  {
    if (record.text && m_pSystem && m_pSystem->GetILog())
    {
      if (record.severity == VALIDATOR_ERROR)
        m_pSystem->GetILog()->Log("\001ERROR: %s", record.text);
      else if (record.severity == VALIDATOR_WARNING)
        m_pSystem->GetILog()->Log("\002WARNING: %s", record.text);
      else
        m_pSystem->GetILog()->Log("%s", record.text);
    }
  }
};

#ifndef ENTITY_VALIDATE
#define VALIDATOR_LOG(pLog, str) ((void)0)
#define VALIDATORS_START \
  bool validate(const char*, ILog*, const Vec3&, IPhysicsStreamer*, void*, int, int) {
#define VALIDATOR(member)
#define VALIDATOR_NORM(member)
#define VALIDATOR_NORM_MSG(member, msg, member1)
#define VALIDATOR_RANGE(member, minval, maxval)
#define VALIDATOR_RANGE2(member, minval, maxval)
#define VALIDATORS_END return true; }
#define ENTITY_VALIDATE(strSource, pStructure) ((void)0)
#define ENTITY_VALIDATE_ERRCODE(strSource, pStructure, iErrCode) ((void)0)
#endif

#endif // _AION_WASM_PAL_VALIDATOR_H_
