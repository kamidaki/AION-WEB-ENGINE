// engine/src/data/ClientCatalogsBlob.cpp
// Persistent compact binary catalog cache serializer/deserializer (ACLG v2).
#include "ClientCatalogsInternal.h"
#include <algorithm>
#include <cstring>

namespace aion_wasm {
using namespace catalog_detail;

namespace {
static void BlobWriteU8(std::vector<uint8_t>& b, uint8_t v) { b.push_back(v); }
static void BlobWriteU16(std::vector<uint8_t>& b, uint16_t v) {
  b.push_back(static_cast<uint8_t>(v & 0xFFu));
  b.push_back(static_cast<uint8_t>((v >> 8) & 0xFFu));
}
static void BlobWriteU32(std::vector<uint8_t>& b, uint32_t v) {
  b.push_back(static_cast<uint8_t>(v & 0xFFu));
  b.push_back(static_cast<uint8_t>((v >> 8) & 0xFFu));
  b.push_back(static_cast<uint8_t>((v >> 16) & 0xFFu));
  b.push_back(static_cast<uint8_t>((v >> 24) & 0xFFu));
}
static void BlobWriteF32(std::vector<uint8_t>& b, float v) {
  uint32_t bits = 0;
  std::memcpy(&bits, &v, 4);
  BlobWriteU32(b, bits);
}
static void BlobWriteStr(std::vector<uint8_t>& b, const std::string& s) {
  uint32_t n = static_cast<uint32_t>(std::min<size_t>(s.size(), 65535u));
  BlobWriteU16(b, static_cast<uint16_t>(n));
  if (n > 0) b.insert(b.end(), s.data(), s.data() + n);
}

struct BlobReader {
  const uint8_t* p = nullptr;
  size_t n = 0;
  size_t pos = 0;
  bool ok(size_t need) const { return pos + need <= n; }
  uint8_t u8() { return ok(1) ? p[pos++] : 0; }
  uint16_t u16() {
    if (!ok(2)) return 0;
    uint16_t v = static_cast<uint16_t>(p[pos]) | (static_cast<uint16_t>(p[pos + 1]) << 8);
    pos += 2;
    return v;
  }
  uint32_t u32() {
    if (!ok(4)) return 0;
    uint32_t v = static_cast<uint32_t>(p[pos]) | (static_cast<uint32_t>(p[pos + 1]) << 8) |
      (static_cast<uint32_t>(p[pos + 2]) << 16) | (static_cast<uint32_t>(p[pos + 3]) << 24);
    pos += 4;
    return v;
  }
  float f32() {
    uint32_t bits = u32();
    float f = 0.0f;
    std::memcpy(&f, &bits, 4);
    return f;
  }
  std::string str() {
    uint16_t len = u16();
    if (!ok(len)) { pos = n; return {}; }
    std::string s(reinterpret_cast<const char*>(p + pos), len);
    pos += len;
    return s;
  }
};

} // namespace

uint32_t CatalogBuildCacheBlob(uint32_t kindMask) {
  g_catalogBlob.clear();
  // Magic 'ACLG', version 2 (preserves preChainCategory & goodsLists), kindMask
  BlobWriteU32(g_catalogBlob, 0x474C4341u);
  BlobWriteU32(g_catalogBlob, 2u);
  BlobWriteU32(g_catalogBlob, kindMask);

  const bool incSkills = (kindMask & 1u) != 0;
  const bool incLearns = (kindMask & 2u) != 0;
  const bool incQuests = (kindMask & 4u) != 0;
  const bool incFly = (kindMask & 8u) != 0;
  const bool incZone = (kindMask & 16u) != 0;
  const bool incGoods = (kindMask & 32u) != 0;

  BlobWriteU32(g_catalogBlob, incSkills ? static_cast<uint32_t>(g_skillsById.size()) : 0u);
  if (incSkills) {
    for (const auto& kv : g_skillsById) {
      const auto& s = kv.second;
      BlobWriteU32(g_catalogBlob, s.id);
      BlobWriteStr(g_catalogBlob, s.name);
      BlobWriteStr(g_catalogBlob, s.desc);
      BlobWriteStr(g_catalogBlob, s.descLong);
      BlobWriteStr(g_catalogBlob, s.type);
      BlobWriteStr(g_catalogBlob, s.subType);
      BlobWriteStr(g_catalogBlob, s.skillCategory);
      BlobWriteStr(g_catalogBlob, s.activationAttr);
      BlobWriteStr(g_catalogBlob, s.iconName);
      BlobWriteStr(g_catalogBlob, s.costParam);
      BlobWriteStr(g_catalogBlob, s.chainCategory);
      BlobWriteStr(g_catalogBlob, s.preChainCategory);
      BlobWriteStr(g_catalogBlob, s.firstTarget);
      BlobWriteStr(g_catalogBlob, s.targetRange);
      BlobWriteStr(g_catalogBlob, s.targetSlot);
      BlobWriteStr(g_catalogBlob, s.motionName);
      BlobWriteStr(g_catalogBlob, s.fireFx);
      BlobWriteStr(g_catalogBlob, s.hitFx);
      BlobWriteU32(g_catalogBlob, s.delayId);
      BlobWriteU32(g_catalogBlob, s.delayTimeMs);
      BlobWriteU32(g_catalogBlob, s.castingDelayMs);
      BlobWriteU32(g_catalogBlob, s.costEnd);
      BlobWriteU32(g_catalogBlob, s.chainLevel);
      BlobWriteU32(g_catalogBlob, s.chainTimeMs);
      BlobWriteU32(g_catalogBlob, s.firstTargetDist);
    }
  }

  BlobWriteU32(g_catalogBlob, incLearns ? static_cast<uint32_t>(g_skillLearnsByClass.size()) : 0u);
  if (incLearns) {
    for (const auto& kv : g_skillLearnsByClass) {
      BlobWriteStr(g_catalogBlob, kv.first);
      BlobWriteU32(g_catalogBlob, static_cast<uint32_t>(kv.second.size()));
      for (const auto& e : kv.second) {
        BlobWriteU32(g_catalogBlob, e.id);
        BlobWriteStr(g_catalogBlob, e.race);
        BlobWriteU16(g_catalogBlob, e.pcLevel);
        BlobWriteStr(g_catalogBlob, e.skillName);
        BlobWriteU16(g_catalogBlob, e.skillLevel);
        BlobWriteU8(g_catalogBlob, e.learnType);
        BlobWriteU8(g_catalogBlob, e.autoLearn);
        BlobWriteU8(g_catalogBlob, e.uiDisplay);
        BlobWriteU8(g_catalogBlob, e.stigmaDisplay);
      }
    }
  }

  BlobWriteU32(g_catalogBlob, incQuests ? static_cast<uint32_t>(g_questsById.size()) : 0u);
  if (incQuests) {
    for (const auto& kv : g_questsById) {
      const auto& q = kv.second;
      BlobWriteU32(g_catalogBlob, q.id);
      BlobWriteStr(g_catalogBlob, q.name);
      BlobWriteStr(g_catalogBlob, q.desc);
      BlobWriteStr(g_catalogBlob, q.category1);
      BlobWriteStr(g_catalogBlob, q.category2);
      BlobWriteU8(g_catalogBlob, q.fMission);
      BlobWriteU16(g_catalogBlob, q.minLevel);
      BlobWriteU16(g_catalogBlob, q.maxLevel);
      BlobWriteU16(g_catalogBlob, q.clientLevel);
      BlobWriteU16(g_catalogBlob, q.maxRepeat);
      BlobWriteU32(g_catalogBlob, q.rewardExp1);
      BlobWriteU32(g_catalogBlob, q.rewardGold1);
      BlobWriteStr(g_catalogBlob, q.classPermitted);
      BlobWriteStr(g_catalogBlob, q.racePermitted);
    }
  }

  BlobWriteU32(g_catalogBlob, incFly ? static_cast<uint32_t>(g_flyPathsById.size()) : 0u);
  if (incFly) {
    for (const auto& kv : g_flyPathsById) {
      const auto& f = kv.second;
      BlobWriteU32(g_catalogBlob, f.groupId);
      BlobWriteU8(g_catalogBlob, f.fixedCamera);
      BlobWriteU32(g_catalogBlob, f.pathId);
      BlobWriteStr(g_catalogBlob, f.file);
      BlobWriteF32(g_catalogBlob, f.start.x);
      BlobWriteF32(g_catalogBlob, f.start.y);
      BlobWriteF32(g_catalogBlob, f.start.z);
      BlobWriteStr(g_catalogBlob, f.start.world);
      BlobWriteF32(g_catalogBlob, f.end.x);
      BlobWriteF32(g_catalogBlob, f.end.y);
      BlobWriteF32(g_catalogBlob, f.end.z);
      BlobWriteStr(g_catalogBlob, f.end.world);
    }
  }

  BlobWriteU32(g_catalogBlob, incZone ? static_cast<uint32_t>(g_zoneMapsById.size()) : 0u);
  if (incZone) {
    for (const auto& kv : g_zoneMapsById) {
      const auto& z = kv.second;
      BlobWriteU32(g_catalogBlob, z.id);
      BlobWriteStr(g_catalogBlob, z.name);
      BlobWriteF32(g_catalogBlob, z.worldWidth);
      BlobWriteF32(g_catalogBlob, z.worldHeight);
      BlobWriteStr(g_catalogBlob, z.mapCategory);
      BlobWriteF32(g_catalogBlob, z.offsetX);
      BlobWriteF32(g_catalogBlob, z.offsetY);
      BlobWriteF32(g_catalogBlob, z.mapWidth);
      BlobWriteF32(g_catalogBlob, z.mapHeight);
    }
  }

  BlobWriteU32(g_catalogBlob, incGoods ? static_cast<uint32_t>(g_goodsListsById.size()) : 0u);
  if (incGoods) {
    for (const auto& kv : g_goodsListsById) {
      const auto& g = kv.second;
      BlobWriteU32(g_catalogBlob, g.id);
      BlobWriteStr(g_catalogBlob, g.name);
      BlobWriteStr(g_catalogBlob, g.desc);
      BlobWriteU32(g_catalogBlob, static_cast<uint32_t>(g.items.size()));
      for (const auto& itm : g.items) BlobWriteStr(g_catalogBlob, itm);
    }
  }

  return static_cast<uint32_t>(g_catalogBlob.size());
}

const uint8_t* CatalogGetCacheBlobPtr() {
  return g_catalogBlob.empty() ? nullptr : g_catalogBlob.data();
}

uint32_t CatalogGetCacheBlobSize() {
  return static_cast<uint32_t>(g_catalogBlob.size());
}

uint32_t CatalogLoadCacheBlob(const uint8_t* ptr, uint32_t len) {
  if (!ptr || len < 32) return 0;
  BlobReader r{ptr, len, 0};
  const uint32_t magic = r.u32();
  const uint32_t ver = r.u32();
  const uint32_t mask = r.u32();
  (void)mask;
  if (magic != 0x474C4341u || (ver != 1u && ver != 2u)) return 0;

  uint32_t loaded = 0;
  const uint32_t skillCount = r.u32();
  for (uint32_t i = 0; i < skillCount && r.pos < r.n; ++i) {
    CompactSkillEntry s;
    s.id = r.u32();
    s.name = r.str();
    s.desc = r.str();
    s.descLong = r.str();
    s.type = r.str();
    s.subType = r.str();
    s.skillCategory = r.str();
    s.activationAttr = r.str();
    s.iconName = r.str();
    s.costParam = r.str();
    s.chainCategory = r.str();
    if (ver >= 2u) s.preChainCategory = r.str();
    s.firstTarget = r.str();
    s.targetRange = r.str();
    s.targetSlot = r.str();
    s.motionName = r.str();
    s.fireFx = r.str();
    s.hitFx = r.str();
    s.delayId = r.u32();
    s.delayTimeMs = r.u32();
    s.castingDelayMs = r.u32();
    s.costEnd = r.u32();
    s.chainLevel = r.u32();
    s.chainTimeMs = r.u32();
    s.firstTargetDist = r.u32();
    if (s.id != 0) {
      if (!s.name.empty()) g_skillIdByLowerName[ToAsciiLower(s.name)] = s.id;
      g_skillsById[s.id] = std::move(s);
      ++loaded;
    }
  }

  const uint32_t learnClassCount = r.u32();
  for (uint32_t ci = 0; ci < learnClassCount && r.pos < r.n; ++ci) {
    std::string cls = r.str();
    const uint32_t rows = r.u32();
    auto& vec = g_skillLearnsByClass[cls];
    vec.clear();
    vec.reserve(rows);
    for (uint32_t ri = 0; ri < rows && r.pos < r.n; ++ri) {
      CompactSkillLearnEntry e;
      e.className = cls;
      e.id = r.u32();
      e.race = r.str();
      e.pcLevel = r.u16();
      e.skillName = r.str();
      e.skillLevel = r.u16();
      e.learnType = r.u8();
      e.autoLearn = r.u8();
      e.uiDisplay = r.u8();
      e.stigmaDisplay = r.u8();
      vec.push_back(std::move(e));
      ++g_totalSkillLearns;
      ++loaded;
    }
  }

  const uint32_t questCount = r.u32();
  for (uint32_t i = 0; i < questCount && r.pos < r.n; ++i) {
    CompactQuestEntry q;
    q.id = r.u32();
    q.name = r.str();
    q.desc = r.str();
    q.category1 = r.str();
    q.category2 = r.str();
    q.fMission = r.u8();
    q.minLevel = r.u16();
    q.maxLevel = r.u16();
    q.clientLevel = r.u16();
    q.maxRepeat = r.u16();
    q.rewardExp1 = r.u32();
    q.rewardGold1 = r.u32();
    q.classPermitted = r.str();
    q.racePermitted = r.str();
    if (q.id != 0) {
      g_questsById[q.id] = std::move(q);
      ++loaded;
    }
  }

  const uint32_t flyCount = r.u32();
  for (uint32_t i = 0; i < flyCount && r.pos < r.n; ++i) {
    CompactFlyPathEntry f;
    f.groupId = r.u32();
    f.fixedCamera = r.u8();
    f.pathId = r.u32();
    f.file = r.str();
    f.start.x = r.f32();
    f.start.y = r.f32();
    f.start.z = r.f32();
    f.start.world = r.str();
    f.end.x = r.f32();
    f.end.y = r.f32();
    f.end.z = r.f32();
    f.end.world = r.str();
    if (f.groupId != 0) {
      g_flyPathsById[f.groupId] = std::move(f);
      ++loaded;
    }
  }

  const uint32_t zoneCount = r.u32();
  for (uint32_t i = 0; i < zoneCount && r.pos < r.n; ++i) {
    CompactZoneMapEntry z;
    z.id = r.u32();
    z.name = r.str();
    z.worldWidth = r.f32();
    z.worldHeight = r.f32();
    z.mapCategory = r.str();
    z.offsetX = r.f32();
    z.offsetY = r.f32();
    z.mapWidth = r.f32();
    z.mapHeight = r.f32();
    if (z.id != 0) {
      if (!z.name.empty()) g_zoneIdByLowerName[ToAsciiLower(z.name)] = z.id;
      g_zoneMapsById[z.id] = std::move(z);
      ++loaded;
    }
  }

  if (ver >= 2u && r.pos + 4 <= r.n) {
    const uint32_t goodsCount = r.u32();
    for (uint32_t i = 0; i < goodsCount && r.pos < r.n; ++i) {
      CompactGoodsListEntry g;
      g.id = r.u32();
      g.name = r.str();
      g.desc = r.str();
      const uint32_t itemCnt = r.u32();
      g.items.reserve(itemCnt);
      for (uint32_t j = 0; j < itemCnt && r.pos < r.n; ++j) g.items.push_back(r.str());
      if (g.id != 0) {
        g_goodsListsById[g.id] = std::move(g);
        ++loaded;
      }
    }
  }

  return loaded;
}


} // namespace aion_wasm
