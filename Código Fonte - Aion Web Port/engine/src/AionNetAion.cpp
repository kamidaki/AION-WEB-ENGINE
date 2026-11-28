// engine-wasm/src/AionNetAion.cpp
// Bit-exact AION Classic 5.0 Cryptographic & Binary Protocol Implementation:
// - LoginServer (:2106): BlowfishCipher (PI init tables), XORPass, Checksum, RSA-1024 ('WEBP')
// - GameServer (:7777): SM_KEY unwrap, EncryptionKeyPair rolling XOR, Classic 5.0 opcodes
// - World Entity Replication backed by CryEntitySystem CIDGenerator.

#include "AionNetAion.h"
#include "WebSystemPal.h"
#include "IDGenerator.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#endif

namespace aion_wasm {

namespace {

// ---------- JSON / Byte Helpers ----------
static void AppendJsonStr(std::string& out, const std::string& s) {
  out.push_back('"');
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char b[8];
          std::snprintf(b, sizeof(b), "\\u%04x", (unsigned)c);
          out += b;
        } else {
          out.push_back(static_cast<char>(c));
        }
    }
  }
  out.push_back('"');
}

static void AppendUtf8Char(std::string& out, uint32_t cp) {
  if (cp < 0x80) {
    out.push_back(static_cast<char>(cp));
  } else if (cp < 0x800) {
    out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  } else if (cp < 0x10000) {
    out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  } else {
    out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  }
}

struct ByteReader {
  const uint8_t* ptr = nullptr;
  size_t len = 0;
  size_t pos = 0;

  size_t Remaining() const { return pos < len ? len - pos : 0; }
  bool Skip(size_t n) {
    if (Remaining() < n) return false;
    pos += n;
    return true;
  }
  uint8_t ReadU8() { return pos < len ? ptr[pos++] : 0; }
  uint16_t PeekU16() const {
    if (Remaining() < 2) return 0;
    return static_cast<uint16_t>(ptr[pos]) | (static_cast<uint16_t>(ptr[pos + 1]) << 8);
  }
  uint16_t ReadU16() {
    if (Remaining() < 2) return 0;
    uint16_t v = static_cast<uint16_t>(ptr[pos]) | (static_cast<uint16_t>(ptr[pos + 1]) << 8);
    pos += 2;
    return v;
  }
  uint32_t ReadU32() {
    if (Remaining() < 4) return 0;
    uint32_t v = static_cast<uint32_t>(ptr[pos]) |
      (static_cast<uint32_t>(ptr[pos + 1]) << 8) |
      (static_cast<uint32_t>(ptr[pos + 2]) << 16) |
      (static_cast<uint32_t>(ptr[pos + 3]) << 24);
    pos += 4;
    return v;
  }
  uint64_t ReadU64() {
    const uint64_t lo = static_cast<uint64_t>(ReadU32());
    const uint64_t hi = static_cast<uint64_t>(ReadU32());
    return lo | (hi << 32);
  }
  int32_t ReadI32() { return static_cast<int32_t>(ReadU32()); }
  float ReadF32() {
    uint32_t u = ReadU32();
    float f = 0.0f;
    std::memcpy(&f, &u, 4);
    return f;
  }
  std::string ReadWStr() {
    std::string out;
    while (Remaining() >= 2) {
      uint16_t ch = ReadU16();
      if (ch == 0) break;
      AppendUtf8Char(out, ch);
    }
    return out;
  }
  std::string ReadFixedWStr(size_t charCount) {
    const size_t totalBytes = (charCount + 1) * 2;
    if (Remaining() < totalBytes) {
      Skip(Remaining());
      return {};
    }
    const size_t start = pos;
    std::string out = ReadWStr();
    pos = start + totalBytes;
    return out;
  }
  std::string ReadWStrUnits(size_t charUnits) {
    std::string out;
    for (size_t i = 0; i < charUnits && Remaining() >= 2; ++i) {
      uint16_t ch = ReadU16();
      if (ch != 0) AppendUtf8Char(out, ch);
    }
    return out;
  }
};

struct ByteWriter {
  std::vector<uint8_t> buf;
  void WriteU8(uint8_t v) { buf.push_back(v); }
  void WriteU16(uint16_t v) {
    buf.push_back(static_cast<uint8_t>(v & 0xFF));
    buf.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
  }
  void WriteU32(uint32_t v) {
    buf.push_back(static_cast<uint8_t>(v & 0xFF));
    buf.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
    buf.push_back(static_cast<uint8_t>((v >> 16) & 0xFF));
    buf.push_back(static_cast<uint8_t>((v >> 24) & 0xFF));
  }
  void WriteU64(uint64_t v) {
    WriteU32(static_cast<uint32_t>(v & 0xFFFFFFFFull));
    WriteU32(static_cast<uint32_t>((v >> 32) & 0xFFFFFFFFull));
  }
  void WriteF32(float f) {
    uint32_t u = 0;
    std::memcpy(&u, &f, 4);
    WriteU32(u);
  }
  void WriteBytes(const uint8_t* p, size_t n) {
    if (p && n) buf.insert(buf.end(), p, p + n);
  }
  void WriteZeros(size_t n) { buf.insert(buf.end(), n, 0); }
  uint16_t WriteWStrInternal(const char* utf8, bool appendNull) {
    uint16_t units = 0;
    if (utf8) {
      const uint8_t* p = reinterpret_cast<const uint8_t*>(utf8);
      while (*p) {
        uint32_t cp = *p++;
        if (cp >= 0x80) {
          if ((cp & 0xE0) == 0xC0 && (p[0] & 0xC0) == 0x80) {
            cp = ((cp & 0x1F) << 6) | (*p++ & 0x3F);
          } else if ((cp & 0xF0) == 0xE0 && (p[0] & 0xC0) == 0x80 && (p[1] & 0xC0) == 0x80) {
            cp = ((cp & 0x0F) << 12) | ((p[0] & 0x3F) << 6) | (p[1] & 0x3F);
            p += 2;
          } else if ((cp & 0xF8) == 0xF0 && (p[0] & 0xC0) == 0x80 && (p[1] & 0xC0) == 0x80 && (p[2] & 0xC0) == 0x80) {
            cp = ((cp & 0x07) << 18) | ((p[0] & 0x3F) << 12) | ((p[1] & 0x3F) << 6) | (p[2] & 0x3F);
            p += 3;
          }
        }
        if (cp <= 0xFFFF) {
          WriteU16(static_cast<uint16_t>(cp));
          ++units;
        } else {
          cp -= 0x10000;
          WriteU16(static_cast<uint16_t>(0xD800 + (cp >> 10)));
          WriteU16(static_cast<uint16_t>(0xDC00 + (cp & 0x3FF)));
          units += 2;
        }
      }
    }
    if (appendNull) WriteU16(0);
    return units;
  }
  void WriteWStr(const char* utf8) { (void)WriteWStrInternal(utf8, true); }
  uint16_t WriteWStrNoNull(const char* utf8) { return WriteWStrInternal(utf8, false); }
};

// ---------- Exact Blowfish Cipher (matching com.aionemu.loginserver.network.ncrypt.BlowfishCipher) ----------
static const uint32_t BF_PARRAY_INIT[18] = {
  0x243F6A88u, 0x85A308D3u, 0x13198A2Eu, 0x03707344u, 0xA4093822u, 0x299F31D0u,
  0x082EFA98u, 0xEC4E6C89u, 0x452821E6u, 0x38D01377u, 0xBE5466CFu, 0x34E90C6Cu,
  0xC0AC29B7u, 0xC97C50DDu, 0x3F84D5B5u, 0xB5470917u, 0x9216D5D9u, 0x8979FB1Bu
};

static const uint32_t BF_SBOX_INIT[4][256] = {
  {
    0xD1310BA6u, 0x98DFB5ACu, 0x2FFD72DBu, 0xD01ADFB7u, 0xB8E1AFEDu, 0x6A267E96u, 0xBA7C9045u, 0xF12C7F99u,
    0x24A19947u, 0xB3916CF7u, 0x0801F2E2u, 0x858EFC16u, 0x636920D8u, 0x71574E69u, 0xA458FEA3u, 0xF4933D7Eu,
    0x0D95748Fu, 0x728EB658u, 0x718BCD58u, 0x82154AEEu, 0x7B54A41Du, 0xC25A59B5u, 0x9C30D539u, 0x2AF26013u,
    0xC5D1B023u, 0x286085F0u, 0xCA417918u, 0xB8DB38EFu, 0x8E79DCB0u, 0x603A180Eu, 0x6C9E0E8Bu, 0xB01E8A3Eu,
    0xD71577C1u, 0xBD314B27u, 0x78AF2FDAu, 0x55605C60u, 0xE65525F3u, 0xAA55AB94u, 0x57489862u, 0x63E81440u,
    0x55CA396Au, 0x2AAB10B6u, 0xB4CC5C34u, 0x1141E8CEu, 0xA15486AFu, 0x7C72E993u, 0xB3EE1411u, 0x636FBC2Au,
    0x2BA9C55Du, 0x741831F6u, 0xCE5C3E16u, 0x9B87931Eu, 0xAFD6BA33u, 0x6C24CF5Cu, 0x7A325381u, 0x28958677u,
    0x3B8F4898u, 0x6B4BB9AFu, 0xC4BFE81Bu, 0x66282193u, 0x61D809CCu, 0xFB21A991u, 0x487CAC60u, 0x5DEC8032u,
    0xEF845D5Du, 0xE98575B1u, 0xDC262302u, 0xEB651B88u, 0x23893E81u, 0xD396ACC5u, 0x0F6D6FF3u, 0x83F44239u,
    0x2E0B4482u, 0xA4842004u, 0x69C8F04Au, 0x9E1F9B5Eu, 0x21C66842u, 0xF6E96C9Au, 0x670C9C61u, 0xABD388F0u,
    0x6A51A0D2u, 0xD8542F68u, 0x960FA728u, 0xAB5133A3u, 0x6EEF0B6Cu, 0x137A3BE4u, 0xBA3BF050u, 0x7EFB2A98u,
    0xA1F1651Du, 0x39AF0176u, 0x66CA593Eu, 0x82430E88u, 0x8CEE8619u, 0x456F9FB4u, 0x7D84A5C3u, 0x3B8B5EBEu,
    0xE06F75D8u, 0x85C12073u, 0x401A449Fu, 0x56C16AA6u, 0x4ED3AA62u, 0x363F7706u, 0x1BFEDF72u, 0x429B023Du,
    0x37D0D724u, 0xD00A1248u, 0xDB0FEAD3u, 0x49F1C09Bu, 0x075372C9u, 0x80991B7Bu, 0x25D479D8u, 0xF6E8DEF7u,
    0xE3FE501Au, 0xB6794C3Bu, 0x976CE0BDu, 0x04C006BAu, 0xC1A94FB6u, 0x409F60C4u, 0x5E5C9EC2u, 0x196A2463u,
    0x68FB6FAFu, 0x3E6C53B5u, 0x1339B2EBu, 0x3B52EC6Fu, 0x6DFC511Fu, 0x9B30952Cu, 0xCC814544u, 0xAF5EBD09u,
    0xBEE3D004u, 0xDE334AFDu, 0x660F2807u, 0x192E4BB3u, 0xC0CBA857u, 0x45C8740Fu, 0xD20B5F39u, 0xB9D3FBDBu,
    0x5579C0BDu, 0x1A60320Au, 0xD6A100C6u, 0x402C7279u, 0x679F25FEu, 0xFB1FA3CCu, 0x8EA5E9F8u, 0xDB3222F8u,
    0x3C7516DFu, 0xFD616B15u, 0x2F501EC8u, 0xAD0552ABu, 0x323DB5FAu, 0xFD238760u, 0x53317B48u, 0x3E00DF82u,
    0x9E5C57BBu, 0xCA6F8CA0u, 0x1A87562Eu, 0xDF1769DBu, 0xD542A8F6u, 0x287EFFC3u, 0xAC6732C6u, 0x8C4F5573u,
    0x695B27B0u, 0xBBCA58C8u, 0xE1FFA35Du, 0xB8F011A0u, 0x10FA3D98u, 0xFD2183B8u, 0x4AFCB56Cu, 0x2DD1D35Bu,
    0x9A53E479u, 0xB6F84565u, 0xD28E49BCu, 0x4BFB9790u, 0xE1DDF2DAu, 0xA4CB7E33u, 0x62FB1341u, 0xCEE4C6E8u,
    0xEF20CADAu, 0x36774C01u, 0xD07E9EFEu, 0x2BF11FB4u, 0x95DBDA4Du, 0xAE909198u, 0xEAAD8E71u, 0x6B93D5A0u,
    0xD08ED1D0u, 0xAFC725E0u, 0x8E3C5B2Fu, 0x8E7594B7u, 0x8FF6E2FBu, 0xF2122B64u, 0x8888B812u, 0x900DF01Cu,
    0x4FAD5EA0u, 0x688FC31Cu, 0xD1CFF191u, 0xB3A8C1ADu, 0x2F2F2218u, 0xBE0E1777u, 0xEA752DFEu, 0x8B021FA1u,
    0xE5A0CC0Fu, 0xB56F74E8u, 0x18ACF3D6u, 0xCE89E299u, 0xB4A84FE0u, 0xFD13E0B7u, 0x7CC43B81u, 0xD2ADA8D9u,
    0x165FA266u, 0x80957705u, 0x93CC7314u, 0x211A1477u, 0xE6AD2065u, 0x77B5FA86u, 0xC75442F5u, 0xFB9D35CFu,
    0xEBCDAF0Cu, 0x7B3E89A0u, 0xD6411BD3u, 0xAE1E7E49u, 0x00250E2Du, 0x2071B35Eu, 0x226800BBu, 0x57B8E0AFu,
    0x2464369Bu, 0xF009B91Eu, 0x5563911Du, 0x59DFA6AAu, 0x78C14389u, 0xD95A537Fu, 0x207D5BA2u, 0x02E5B9C5u,
    0x83260376u, 0x6295CFA9u, 0x11C81968u, 0x4E734A41u, 0xB3472DCAu, 0x7B14A94Au, 0x1B510052u, 0x9A532915u,
    0xD60F573Fu, 0xBC9BC6E4u, 0x2B60A476u, 0x81E67400u, 0x08BA6FB5u, 0x571BE91Fu, 0xF296EC6Bu, 0x2A0DD915u,
    0xB6636521u, 0xE7B9F9B6u, 0xFF34052Eu, 0xC5855664u, 0x53B02D5Du, 0xA99F8FA1u, 0x08BA4799u, 0x6E85076Au
  },
  {
    0x4B7A70E9u, 0xB5B32944u, 0xDB75092Eu, 0xC4192623u, 0xAD6EA6B0u, 0x49A7DF7Du, 0x9CEE60B8u, 0x8FEDB266u,
    0xECAA8C71u, 0x699A17FFu, 0x5664526Cu, 0xC2B19EE1u, 0x193602A5u, 0x75094C29u, 0xA0591340u, 0xE4183A3Eu,
    0x3F54989Au, 0x5B429D65u, 0x6B8FE4D6u, 0x99F73FD6u, 0xA1D29C07u, 0xEFE830F5u, 0x4D2D38E6u, 0xF0255DC1u,
    0x4CDD2086u, 0x8470EB26u, 0x6382E9C6u, 0x021ECC5Eu, 0x09686B3Fu, 0x3EBAEFC9u, 0x3C971814u, 0x6B6A70A1u,
    0x687F3584u, 0x52A0E286u, 0xB79C5305u, 0xAA500737u, 0x3E07841Cu, 0x7FDEAE5Cu, 0x8E7D44ECu, 0x5716F2B8u,
    0xB03ADA37u, 0xF0500C0Du, 0xF01C1F04u, 0x0200B3FFu, 0xAE0CF51Au, 0x3CB574B2u, 0x25837A58u, 0xDC0921BDu,
    0xD19113F9u, 0x7CA92FF6u, 0x94324773u, 0x22F54701u, 0x3AE5E581u, 0x37C2DADCu, 0xC8B57634u, 0x9AF3DDA7u,
    0xA9446146u, 0x0FD0030Eu, 0xECC8C73Eu, 0xA4751E41u, 0xE238CD99u, 0x3BEA0E2Fu, 0x3280BBA1u, 0x183EB331u,
    0x4E548B38u, 0x4F6DB908u, 0x6F420D03u, 0xF60A04BFu, 0x2CB81290u, 0x24977C79u, 0x5679B072u, 0xBCAF89AFu,
    0xDE9A771Fu, 0xD9930810u, 0xB38BAE12u, 0xDCCF3F2Eu, 0x5512721Fu, 0x2E6B7124u, 0x501ADDE6u, 0x9F84CD87u,
    0x7A584718u, 0x7408DA17u, 0xBC9F9ABCu, 0xE94B7D8Cu, 0xEC7AEC3Au, 0xDB851DFAu, 0x63094366u, 0xC464C3D2u,
    0xEF1C1847u, 0x3215D908u, 0xDD433B37u, 0x24C2BA16u, 0x12A14D43u, 0x2A65C451u, 0x50940002u, 0x133AE4DDu,
    0x71DFF89Eu, 0x10314E55u, 0x81AC77D6u, 0x5F11199Bu, 0x043556F1u, 0xD7A3C76Bu, 0x3C11183Bu, 0x5924A509u,
    0xF28FE6EDu, 0x97F1FBFAu, 0x9EBABF2Cu, 0x1E153C6Eu, 0x86E34570u, 0xEAE96FB1u, 0x860E5E0Au, 0x5A3E2AB3u,
    0x771FE71Cu, 0x4E3D06FAu, 0x2965DCB9u, 0x99E71D0Fu, 0x803E89D6u, 0x5266C825u, 0x2E4CC978u, 0x9C10B36Au,
    0xC6150EBAu, 0x94E2EA78u, 0xA5FC3C53u, 0x1E0A2DF4u, 0xF2F74EA7u, 0x361D2B3Du, 0x1939260Fu, 0x19C27960u,
    0x5223A708u, 0xF71312B6u, 0xEBADFE6Eu, 0xEAC31F66u, 0xE3BC4595u, 0xA67BC883u, 0xB17F37D1u, 0x018CFF28u,
    0xC332DDEFu, 0xBE6C5AA5u, 0x65582185u, 0x68AB9802u, 0xEECEA50Fu, 0xDB2F953Bu, 0x2AEF7DADu, 0x5B6E2F84u,
    0x1521B628u, 0x29076170u, 0xECDD4775u, 0x619F1510u, 0x13CCA830u, 0xEB61BD96u, 0x0334FE1Eu, 0xAA0363CFu,
    0xB5735C90u, 0x4C70A239u, 0xD59E9E0Bu, 0xCBAADE14u, 0xEECC86BCu, 0x60622CA7u, 0x9CAB5CABu, 0xB2F3846Eu,
    0x648B1EAFu, 0x19BDF0CAu, 0xA02369B9u, 0x655ABB50u, 0x40685A32u, 0x3C2AB4B3u, 0x319EE9D5u, 0xC021B8F7u,
    0x9B540B19u, 0x875FA099u, 0x95F7997Eu, 0x623D7DA8u, 0xF837889Au, 0x97E32D77u, 0x11ED935Fu, 0x16681281u,
    0x0E358829u, 0xC7E61FD6u, 0x96DEDFA1u, 0x7858BA99u, 0x57F584A5u, 0x1B227263u, 0x9B83C3FFu, 0x1AC24696u,
    0xCDB30AEBu, 0x532E3054u, 0x8FD948E4u, 0x6DBC3128u, 0x58EBF2EFu, 0x34C6FFEAu, 0xFE28ED61u, 0xEE7C3C73u,
    0x5D4A14D9u, 0xE864B7E3u, 0x42105D14u, 0x203E13E0u, 0x45EEE2B6u, 0xA3AAABEAu, 0xDB6C4F15u, 0xFACB4FD0u,
    0xC742F442u, 0xEF6ABBB5u, 0x654F3B1Du, 0x41CD2105u, 0xD81E799Eu, 0x86854DC7u, 0xE44B476Au, 0x3D816250u,
    0xCF62A1F2u, 0x5B8D2646u, 0xFC8883A0u, 0xC1C7B6A3u, 0x7F1524C3u, 0x69CB7492u, 0x47848A0Bu, 0x5692B285u,
    0x095BBF00u, 0xAD19489Du, 0x1462B174u, 0x23820E00u, 0x58428D2Au, 0x0C55F5EAu, 0x1DADF43Eu, 0x233F7061u,
    0x3372F092u, 0x8D937E41u, 0xD65FECF1u, 0x6C223BDBu, 0x7CDE3759u, 0xCBEE7460u, 0x4085F2A7u, 0xCE77326Eu,
    0xA6078084u, 0x19F8509Eu, 0xE8EFD855u, 0x61D99735u, 0xA969A7AAu, 0xC50C06C2u, 0x5A04ABFCu, 0x800BCADCu,
    0x9E447A2Eu, 0xC3453484u, 0xFDD56705u, 0x0E1E9EC9u, 0xDB73DBD3u, 0x105588CDu, 0x675FDA79u, 0xE3674340u,
    0xC5C43465u, 0x713E38D8u, 0x3D28F89Eu, 0xF16DFF20u, 0x153E21E7u, 0x8FB03D4Au, 0xE6E39F2Bu, 0xDB83ADF7u
  },
  {
    0xE93D5A68u, 0x948140F7u, 0xF64C261Cu, 0x94692934u, 0x411520F7u, 0x7602D4F7u, 0xBCF46B2Eu, 0xD4A20068u,
    0xD4082471u, 0x3320F46Au, 0x43B7D4B7u, 0x500061AFu, 0x1E39F62Eu, 0x97244546u, 0x14214F74u, 0xBF8B8840u,
    0x4D95FC1Du, 0x96B591AFu, 0x70F4DDD3u, 0x66A02F45u, 0xBFBC09ECu, 0x03BD9785u, 0x7FAC6DD0u, 0x31CB8504u,
    0x96EB27B3u, 0x55FD3941u, 0xDA2547E6u, 0xABCA0A9Au, 0x28507825u, 0x530429F4u, 0x0A2C86DAu, 0xE9B66DFBu,
    0x68DC1462u, 0xD7486900u, 0x680EC0A4u, 0x27A18DEEu, 0x4F3FFEA2u, 0xE887AD8Cu, 0xB58CE006u, 0x7AF4D6B6u,
    0xAACE1E7Cu, 0xD3375FECu, 0xCE78A399u, 0x406B2A42u, 0x20FE9E35u, 0xD9F385B9u, 0xEE39D7ABu, 0x3B124E8Bu,
    0x1DC9FAF7u, 0x4B6D1856u, 0x26A36631u, 0xEAE397B2u, 0x3A6EFA74u, 0xDD5B4332u, 0x6841E7F7u, 0xCA7820FBu,
    0xFB0AF54Eu, 0xD8FEB397u, 0x454056ACu, 0xBA489527u, 0x55533A3Au, 0x20838D87u, 0xFE6BA9B7u, 0xD096954Bu,
    0x55A867BCu, 0xA1159A58u, 0xCCA92963u, 0x99E1DB33u, 0xA62A4A56u, 0x3F3125F9u, 0x5EF47E1Cu, 0x9029317Cu,
    0xFDF8E802u, 0x04272F70u, 0x80BB155Cu, 0x05282CE3u, 0x95C11548u, 0xE4C66D22u, 0x48C1133Fu, 0xC70F86DCu,
    0x07F9C9EEu, 0x41041F0Fu, 0x404779A4u, 0x5D886E17u, 0x325F51EBu, 0xD59BC0D1u, 0xF2BCC18Fu, 0x41113564u,
    0x257B7834u, 0x602A9C60u, 0xDFF8E8A3u, 0x1F636C1Bu, 0x0E12B4C2u, 0x02E1329Eu, 0xAF664FD1u, 0xCAD18115u,
    0x6B2395E0u, 0x333E92E1u, 0x3B240B62u, 0xEEBEB922u, 0x85B2A20Eu, 0xE6BA0D99u, 0xDE720C8Cu, 0x2DA2F728u,
    0xD0127845u, 0x95B794FDu, 0x647D0862u, 0xE7CCF5F0u, 0x5449A36Fu, 0x877D48FAu, 0xC39DFD27u, 0xF33E8D1Eu,
    0x0A476341u, 0x992EFF74u, 0x3A6F6EABu, 0xF4F8FD37u, 0xA812DC60u, 0xA1EBDDF8u, 0x991BE14Cu, 0xDB6E6B0Du,
    0xC67B5510u, 0x6D672C37u, 0x2765D43Bu, 0xDCD0E804u, 0xF1290DC7u, 0xCC00FFA3u, 0xB5390F92u, 0x690FED0Bu,
    0x667B9FFBu, 0xCEDB7D9Cu, 0xA091CF0Bu, 0xD9155EA3u, 0xBB132F88u, 0x515BAD24u, 0x7B9479BFu, 0x763BD6EBu,
    0x37392EB3u, 0xCC115979u, 0x8026E297u, 0xF42E312Du, 0x6842ADA7u, 0xC66A2B3Bu, 0x12754CCCu, 0x782EF11Cu,
    0x6A124237u, 0xB79251E7u, 0x06A1BBE6u, 0x4BFB6350u, 0x1A6B1018u, 0x11CAEDFAu, 0x3D25BDD8u, 0xE2E1C3C9u,
    0x44421659u, 0x0A121386u, 0xD90CEC6Eu, 0xD5ABEA2Au, 0x64AF674Eu, 0xDA86A85Fu, 0xBEBFE988u, 0x64E4C3FEu,
    0x9DBC8057u, 0xF0F7C086u, 0x60787BF8u, 0x6003604Du, 0xD1FD8346u, 0xF6381FB0u, 0x7745AE04u, 0xD736FCCCu,
    0x83426B33u, 0xF01EAB71u, 0xB0804187u, 0x3C005E5Fu, 0x77A057BEu, 0xBDE8AE24u, 0x55464299u, 0xBF582E61u,
    0x4E58F48Fu, 0xF2DDFDA2u, 0xF474EF38u, 0x8789BDC2u, 0x5366F9C3u, 0xC8B38E74u, 0xB475F255u, 0x46FCD9B9u,
    0x7AEB2661u, 0x8B1DDF84u, 0x846A0E79u, 0x915F95E2u, 0x466E598Eu, 0x20B45770u, 0x8CD55591u, 0xC902DE4Cu,
    0xB90BACE1u, 0xBB8205D0u, 0x11A86248u, 0x7574A99Eu, 0xB77F19B6u, 0xE0A9DC09u, 0x662D09A1u, 0xC4324633u,
    0xE85A1F02u, 0x09F0BE8Cu, 0x4A99A025u, 0x1D6EFE10u, 0x1AB93D1Du, 0x0BA5A4DFu, 0xA186F20Fu, 0x2868F169u,
    0xDCB7DA83u, 0x573906FEu, 0xA1E2CE9Bu, 0x4FCD7F52u, 0x50115E01u, 0xA70683FAu, 0xA002B5C4u, 0x0DE6D027u,
    0x9AF88C27u, 0x773F8641u, 0xC3604C06u, 0x61A806B5u, 0xF0177A28u, 0xC0F586E0u, 0x006058AAu, 0x30DC7D62u,
    0x11E69ED7u, 0x2338EA63u, 0x53C2DD94u, 0xC2C21634u, 0xBBCBEE56u, 0x90BCB6DEu, 0xEBFC7DA1u, 0xCE591D76u,
    0x6F05E409u, 0x4B7C0188u, 0x39720A3Du, 0x7C927C24u, 0x86E3725Fu, 0x724D9DB9u, 0x1AC15BB4u, 0xD39EB8FCu,
    0xED545578u, 0x08FCA5B5u, 0xD83D7CD3u, 0x4DAD0FC4u, 0x1E50EF5Eu, 0xB161E6F8u, 0xA28514D9u, 0x6C51133Cu,
    0x6FD5C7E7u, 0x56E14EC4u, 0x362ABFCEu, 0xDDC6C837u, 0xD79A3234u, 0x92638212u, 0x670EFA8Eu, 0x406000E0u
  },
  {
    0x3A39CE37u, 0xD3FAF5CFu, 0xABC27737u, 0x5AC52D1Bu, 0x5CB0679Eu, 0x4FA33742u, 0xD3822740u, 0x99BC9BBEu,
    0xD5118E9Du, 0xBF0F7315u, 0xD62D1C7Eu, 0xC700C47Bu, 0xB78C1B6Bu, 0x21A19045u, 0xB26EB1BEu, 0x6A366EB4u,
    0x5748AB2Fu, 0xBC946E79u, 0xC6A376D2u, 0x6549C2C8u, 0x530FF8EEu, 0x468DDE7Du, 0xD5730A1Du, 0x4CD04DC6u,
    0x2939BBDBu, 0xA9BA4650u, 0xAC9526E8u, 0xBE5EE304u, 0xA1FAD5F0u, 0x6A2D519Au, 0x63EF8CE2u, 0x9A86EE22u,
    0xC089C2B8u, 0x43242EF6u, 0xA51E03AAu, 0x9CF2D0A4u, 0x83C061BAu, 0x9BE96A4Du, 0x8FE51550u, 0xBA645BD6u,
    0x2826A2F9u, 0xA73A3AE1u, 0x4BA99586u, 0xEF5562E9u, 0xC72FEFD3u, 0xF752F7DAu, 0x3F046F69u, 0x77FA0A59u,
    0x80E4A915u, 0x87B08601u, 0x9B09E6ADu, 0x3B3EE593u, 0xE990FD5Au, 0x9E34D797u, 0x2CF0B7D9u, 0x022B8B51u,
    0x96D5AC3Au, 0x017DA67Du, 0xD1CF3ED6u, 0x7C7D2D28u, 0x1F9F25CFu, 0xADF2B89Bu, 0x5AD6B472u, 0x5A88F54Cu,
    0xE029AC71u, 0xE019A5E6u, 0x47B0ACFDu, 0xED93FA9Bu, 0xE8D3C48Du, 0x283B57CCu, 0xF8D56629u, 0x79132E28u,
    0x785F0191u, 0xED756055u, 0xF7960E44u, 0xE3D35E8Cu, 0x15056DD4u, 0x88F46DBAu, 0x03A16125u, 0x0564F0BDu,
    0xC3EB9E15u, 0x3C9057A2u, 0x97271AECu, 0xA93A072Au, 0x1B3F6D9Bu, 0x1E6321F5u, 0xF59C66FBu, 0x26DCF319u,
    0x7533D928u, 0xB155FDF5u, 0x03563482u, 0x8ABA3CBBu, 0x28517711u, 0xC20AD9F8u, 0xABCC5167u, 0xCCAD925Fu,
    0x4DE81751u, 0x3830DC8Eu, 0x379D5862u, 0x9320F991u, 0xEA7A90C2u, 0xFB3E7BCEu, 0x5121CE64u, 0x774FBE32u,
    0xA8B6E37Eu, 0xC3293D46u, 0x48DE5369u, 0x6413E680u, 0xA2AE0810u, 0xDD6DB224u, 0x69852DFDu, 0x09072166u,
    0xB39A460Au, 0x6445C0DDu, 0x586CDECFu, 0x1C20C8AEu, 0x5BBEF7DDu, 0x1B588D40u, 0xCCD2017Fu, 0x6BB4E3BBu,
    0xDDA26A7Eu, 0x3A59FF45u, 0x3E350A44u, 0xBCB4CDD5u, 0x72EACEA8u, 0xFA6484BBu, 0x8D6612AEu, 0xBF3C6F47u,
    0xD29BE463u, 0x542F5D9Eu, 0xAEC2771Bu, 0xF64E6370u, 0x740E0D8Du, 0xE75B1357u, 0xF8721671u, 0xAF537D5Du,
    0x4040CB08u, 0x4EB4E2CCu, 0x34D2466Au, 0x0115AF84u, 0xE1B00428u, 0x95983A1Du, 0x06B89FB4u, 0xCE6EA048u,
    0x6F3F3B82u, 0x3520AB82u, 0x011A1D4Bu, 0x277227F8u, 0x611560B1u, 0xE7933FDCu, 0xBB3A792Bu, 0x344525BDu,
    0xA08839E1u, 0x51CE794Bu, 0x2F32C9B7u, 0xA01FBAC9u, 0xE01CC87Eu, 0xBCC7D1F6u, 0xCF0111C3u, 0xA1E8AAC7u,
    0x1A908749u, 0xD44FBD9Au, 0xD0DADECBu, 0xD50ADA38u, 0x0339C32Au, 0xC6913667u, 0x8DF9317Cu, 0xE0B12B4Fu,
    0xF79E59B7u, 0x43F5BB3Au, 0xF2D519FFu, 0x27D9459Cu, 0xBF97222Cu, 0x15E6FC2Au, 0x0F91FC71u, 0x9B941525u,
    0xFAE59361u, 0xCEB69CEBu, 0xC2A86459u, 0x12BAA8D1u, 0xB6C1075Eu, 0xE3056A0Cu, 0x10D25065u, 0xCB03A442u,
    0xE0EC6E0Eu, 0x1698DB3Bu, 0x4C98A0BEu, 0x3278E964u, 0x9F1F9532u, 0xE0D392DFu, 0xD3A0342Bu, 0x8971F21Eu,
    0x1B0A7441u, 0x4BA3348Cu, 0xC5BE7120u, 0xC37632D8u, 0xDF359F8Du, 0x9B992F2Eu, 0xE60B6F47u, 0x0FE3F11Du,
    0xE54CDA54u, 0x1EDAD891u, 0xCE6279CFu, 0xCD3E7E6Fu, 0x1618B166u, 0xFD2C1D05u, 0x848FD2C5u, 0xF6FB2299u,
    0xF523F357u, 0xA6327623u, 0x93A83531u, 0x56CCCD02u, 0xACF08162u, 0x5A75EBB5u, 0x6E163697u, 0x88D273CCu,
    0xDE966292u, 0x81B949D0u, 0x4C50901Bu, 0x71C65614u, 0xE6C6C7BDu, 0x327A140Au, 0x45E1D006u, 0xC3F27B9Au,
    0xC9AA53FDu, 0x62A80F00u, 0xBB25BFE2u, 0x35BDD2F6u, 0x71126905u, 0xB2040222u, 0xB6CBCF7Cu, 0xCD769C2Bu,
    0x53113EC0u, 0x1640E3D3u, 0x38ABBD60u, 0x2547ADF0u, 0xBA38209Cu, 0xF746CE76u, 0x77AFA1C5u, 0x20756060u,
    0x85CBFE4Eu, 0x8AE88DD8u, 0x7AAAF9B0u, 0x4CF9AA7Eu, 0x1948C25Cu, 0x02FB8A8Cu, 0x01C36AE4u, 0xD6EBE1F9u,
    0x90D4F869u, 0xA65CDEA0u, 0x3F09252Du, 0xC208E69Fu, 0xB74E6132u, 0xCE77E25Bu, 0x578FDFE3u, 0x3AC372E6u
  }
};

struct AionBlowfish {
  uint32_t P[18];
  uint32_t S[4][256];

  static uint32_t ReadLE32(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) |
           (static_cast<uint32_t>(p[2]) << 16) | (static_cast<uint32_t>(p[3]) << 24);
  }
  static void WriteLE32(uint8_t* p, uint32_t v) {
    p[0] = static_cast<uint8_t>(v & 0xFF);
    p[1] = static_cast<uint8_t>((v >> 8) & 0xFF);
    p[2] = static_cast<uint8_t>((v >> 16) & 0xFF);
    p[3] = static_cast<uint8_t>((v >> 24) & 0xFF);
  }
  uint32_t F(uint32_t x) const {
    uint32_t d = x & 0xFFu;
    uint32_t c = (x >> 8) & 0xFFu;
    uint32_t b = (x >> 16) & 0xFFu;
    uint32_t a = (x >> 24) & 0xFFu;
    return ((S[0][a] + S[1][b]) ^ S[2][c]) + S[3][d];
  }
  void Cipher(uint8_t* data, size_t len) const {
    const size_t blocks = len >> 3;
    for (size_t k = 0; k < blocks; ++k) {
      uint8_t* p = data + (k << 3);
      uint32_t xl = ReadLE32(p);
      uint32_t xr = ReadLE32(p + 4);
      for (int i = 0; i < 16; ++i) {
        xl ^= P[i];
        xr ^= F(xl);
        std::swap(xl, xr);
      }
      std::swap(xl, xr);
      xr ^= P[16];
      xl ^= P[17];
      WriteLE32(p, xl);
      WriteLE32(p + 4, xr);
    }
  }
  void Decipher(uint8_t* data, size_t len) const {
    const size_t blocks = len >> 3;
    for (size_t k = 0; k < blocks; ++k) {
      uint8_t* p = data + (k << 3);
      uint32_t lb = ReadLE32(p);
      uint32_t rb = ReadLE32(p + 4);
      for (int i = 17; i > 1; --i) {
        lb ^= P[i];
        rb ^= F(lb);
        std::swap(lb, rb);
      }
      std::swap(lb, rb);
      rb ^= P[1];
      lb ^= P[0];
      WriteLE32(p, lb);
      WriteLE32(p + 4, rb);
    }
  }
  void UpdateKey(const uint8_t* key, size_t keyLen) {
    std::memcpy(S, BF_SBOX_INIT, sizeof(BF_SBOX_INIT));
    size_t ki = 0;
    for (int i = 0; i < 18; ++i) {
      uint32_t d = 0;
      for (int j = 0; j < 4; ++j) {
        d = (d << 8) | key[ki++];
        if (ki >= keyLen) ki = 0;
      }
      P[i] = BF_PARRAY_INIT[i] ^ d;
    }
    uint8_t b[8] = {0};
    for (int i = 0; i < 18; i += 2) {
      Cipher(b, 8);
      P[i] = ReadLE32(b);
      P[i + 1] = ReadLE32(b + 4);
    }
    for (int s = 0; s < 4; ++s) {
      for (int j = 0; j < 256; j += 2) {
        Cipher(b, 8);
        S[s][j] = ReadLE32(b);
        S[s][j + 1] = ReadLE32(b + 4);
      }
    }
  }
};

// ---------- Exact LoginServer XORPass + Checksum + 1024-bit RSA ----------
static const uint8_t STATIC_LOGIN_BLOWFISH_KEY[16] = {
  0x6b, 0x60, 0xcb, 0x5b, 0x82, 0xce, 0x90, 0xb1,
  0xcc, 0x2b, 0x6c, 0x55, 0x6c, 0x6c, 0x6c, 0x6c
};

static void LoginDecXORPass(uint8_t* data, size_t len) {
  if (len < 12 || (len & 3) != 0) return;
  uint32_t ecx = AionBlowfish::ReadLE32(data + len - 8);
  for (size_t pos = len - 12; pos >= 4; pos -= 4) {
    uint32_t edx = AionBlowfish::ReadLE32(data + pos);
    uint32_t plain = edx ^ ecx;
    ecx -= plain;
    AionBlowfish::WriteLE32(data + pos, plain);
    if (pos == 4) break;
  }
}

static bool LoginVerifyChecksum(const uint8_t* data, size_t len) {
  if ((len & 3) != 0 || len <= 4) return false;
  uint32_t sum = 0;
  for (size_t i = 0; i < len - 4; i += 4) {
    sum ^= AionBlowfish::ReadLE32(data + i);
  }
  uint32_t tail = AionBlowfish::ReadLE32(data + len - 4);
  return sum == tail;
}

static void LoginAppendChecksum(uint8_t* data, size_t len) {
  if ((len & 3) != 0 || len <= 4) return;
  uint32_t sum = 0;
  for (size_t i = 0; i < len - 4; i += 4) {
    sum ^= AionBlowfish::ReadLE32(data + i);
  }
  AionBlowfish::WriteLE32(data + len - 4, sum);
}

static void UnscrambleRsaModulus(const uint8_t scrambled[128], uint8_t outModulus[128]) {
  std::memcpy(outModulus, scrambled, 128);
  for (int i = 0; i < 0x40; ++i) outModulus[0x40 + i] ^= outModulus[i];
  for (int i = 0; i < 4; ++i) outModulus[0x0d + i] ^= outModulus[0x34 + i];
  for (int i = 0; i < 0x40; ++i) outModulus[i] ^= outModulus[0x40 + i];
  for (int i = 0; i < 4; ++i) std::swap(outModulus[i], outModulus[0x4d + i]);
}

struct Big1024 {
  uint32_t d[33] = {0}; // little-endian base 2^32 limbs, d[32] guard
};

static void BigFromBE128(const uint8_t be[128], Big1024& out) {
  std::memset(out.d, 0, sizeof(out.d));
  for (int i = 0; i < 32; ++i) {
    const uint8_t* p = be + (31 - i) * 4;
    out.d[i] = (static_cast<uint32_t>(p[0]) << 24) |
               (static_cast<uint32_t>(p[1]) << 16) |
               (static_cast<uint32_t>(p[2]) << 8) |
               static_cast<uint32_t>(p[3]);
  }
}

static void BigToBE128(const Big1024& a, uint8_t be[128]) {
  for (int i = 0; i < 32; ++i) {
    uint8_t* p = be + (31 - i) * 4;
    p[0] = static_cast<uint8_t>((a.d[i] >> 24) & 0xFF);
    p[1] = static_cast<uint8_t>((a.d[i] >> 16) & 0xFF);
    p[2] = static_cast<uint8_t>((a.d[i] >> 8) & 0xFF);
    p[3] = static_cast<uint8_t>(a.d[i] & 0xFF);
  }
}

static bool BigGte(const Big1024& a, const Big1024& b) {
  for (int i = 32; i >= 0; --i) {
    if (a.d[i] != b.d[i]) return a.d[i] > b.d[i];
  }
  return true;
}

static void BigSubInPlace(Big1024& a, const Big1024& b) {
  uint64_t borrow = 0;
  for (int i = 0; i < 33; ++i) {
    uint64_t sub = static_cast<uint64_t>(b.d[i]) + borrow;
    if (a.d[i] >= sub) {
      a.d[i] = static_cast<uint32_t>(a.d[i] - sub);
      borrow = 0;
    } else {
      a.d[i] = static_cast<uint32_t>((1ULL << 32) + a.d[i] - sub);
      borrow = 1;
    }
  }
}

static void BigAddMod(const Big1024& a, const Big1024& b, const Big1024& mod, Big1024& out) {
  uint64_t carry = 0;
  for (int i = 0; i < 33; ++i) {
    uint64_t s = static_cast<uint64_t>(a.d[i]) + b.d[i] + carry;
    out.d[i] = static_cast<uint32_t>(s & 0xFFFFFFFFu);
    carry = s >> 32;
  }
  if (BigGte(out, mod)) {
    BigSubInPlace(out, mod);
  }
}

static void BigMulMod(const Big1024& a, const Big1024& b, const Big1024& mod, Big1024& out) {
  Big1024 acc;
  for (int bit = 1023; bit >= 0; --bit) {
    Big1024 dbl;
    BigAddMod(acc, acc, mod, dbl);
    acc = dbl;
    if ((a.d[bit >> 5] >> (bit & 31)) & 1u) {
      Big1024 sum;
      BigAddMod(acc, b, mod, sum);
      acc = sum;
    }
  }
  out = acc;
}

static void RsaEncrypt65537BE(const uint8_t plain[128], const uint8_t modBE[128], uint8_t cipherBE[128]) {
  Big1024 m, n;
  BigFromBE128(plain, m);
  BigFromBE128(modBE, n);
  if (BigGte(m, n)) BigSubInPlace(m, n);
  Big1024 r = m;
  for (int i = 0; i < 16; ++i) {
    Big1024 sq;
    BigMulMod(r, r, n, sq);
    r = sq;
  }
  Big1024 res;
  BigMulMod(r, m, n, res);
  BigToBE128(res, cipherBE);
}

// ---------- Exact GameServer Cipher (Crypt.java + EncryptionKeyPair.java) ----------
static const char STATIC_GAME_KEY[65] = "nKO/WctQ0AVLbpzfBkS6NevDYT8ourG5CRlmdjyJ72aswx4EPq1UgZhFMXH?3iI9";
static constexpr uint8_t GAME_STATIC_SERVER_BYTE = 0x65;
static constexpr uint8_t GAME_STATIC_CLIENT_BYTE = 0x6F;

struct EquippedVisualItem {
  uint32_t slot = 0;
  uint32_t itemId = 0;
  uint32_t color = 0;
};

struct EntityAppearance {
  bool present = false;
  uint32_t skinRGB = 0xFFDFC4B4u;
  uint32_t hairRGB = 0xFF3A2820u;
  uint32_t eyeRGB = 0;
  uint32_t lipRGB = 0;
  uint16_t face = 1;
  uint16_t hair = 1;
  float height = 1.0f;
};

struct WorldEntityState {
  uint32_t serverObjId = 0;
  int32_t localEntityId = -1;
  size_t snapshotIdx = SIZE_MAX;
  bool isNpc = false;
  uint32_t templateId = 0;
  uint32_t l10nId = 0;
  std::string name;
  uint8_t race = 0;
  uint8_t playerClass = 0;
  uint8_t gender = 0;
  uint8_t hpPct = 100;
  uint8_t level = 1;
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
  float destX = 0.0f;
  float destY = 0.0f;
  float destZ = 0.0f;
  float vx = 0.0f;
  float vy = 0.0f;
  float vz = 0.0f;
  uint8_t heading = 0;
  uint8_t moveTypeMask = 0;
  uint8_t glideFlag = 0;
  uint8_t stateFlags = 0;
  uint16_t customDisplay = 0;
  uint16_t customDeny = 0;
  uint32_t timestampMs = 0;
  EntityAppearance appearance;
  std::vector<EquippedVisualItem> visibleItems;
};

static AionBlowfish g_loginBf;
static bool g_loginFirstPacket = true;
static uint32_t g_loginSessionId = 0;
static uint8_t g_rsaModulus[128] = {0};
static uint8_t g_loginBlowfishKey[16] = {0};

static bool g_loginAuthed = false;
static uint32_t g_accountId = 0;
static uint32_t g_loginOk = 0;
static uint32_t g_playOk1 = 0;
static uint32_t g_playOk2 = 0;
static uint8_t g_selectedServerId = 1;
static uint32_t g_selectedWorldId = 0;

static bool g_gameKeyReady = false;
static bool g_inGame = false;
static uint8_t g_gameServerKey[8] = {0};
static uint8_t g_gameClientKey[8] = {0};

static std::vector<uint8_t> g_txFrame;
static std::string g_lastEventJson = "{}";
static std::string g_statusSummary = "OFFLINE";

static CIDGenerator g_worldIdGen;
static std::unordered_map<uint32_t, WorldEntityState> g_worldEntities;
static std::vector<WasmEntitySnapshot> g_worldSnapshots;
static uint32_t g_worldSnapshotSeq = 0;
static uint32_t g_worldSpawnSeq = 0;
static uint32_t g_netClockFallbackMs = 1;
static std::string g_worldEntitiesLazyJson = "[]";
static std::string g_entityMetaJsonTmp = "{}";

static uint32_t GetNetTimeMs() {
#ifdef __EMSCRIPTEN__
  return static_cast<uint32_t>(emscripten_get_now());
#else
  return ++g_netClockFallbackMs;
#endif
}

static std::string EncodeBase64Bytes(const uint8_t* data, size_t len) {
  static constexpr char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2) / 3) * 4);
  for (size_t i = 0; i < len; i += 3) {
    uint32_t v = static_cast<uint32_t>(data[i]) << 16;
    if (i + 1 < len) v |= static_cast<uint32_t>(data[i + 1]) << 8;
    if (i + 2 < len) v |= static_cast<uint32_t>(data[i + 2]);
    out.push_back(B64[(v >> 18) & 63]);
    out.push_back(B64[(v >> 12) & 63]);
    out.push_back((i + 1 < len) ? B64[(v >> 6) & 63] : '=');
    out.push_back((i + 2 < len) ? B64[v & 63] : '=');
  }
  return out;
}

static uint16_t EncodeClientOp(uint16_t op) {
  return static_cast<uint16_t>(((op + 0xC4u) & 0xFFFFu) ^ 0x36u);
}

static uint16_t DecodeServerOp(uint16_t wireOp) {
  return static_cast<uint16_t>(((wireOp ^ 0xD4u) - 0xC4u) & 0xFFFFu);
}

static void IncrementGameKey(uint8_t key[8], size_t size) {
  uint64_t val = 0;
  for (int i = 0; i < 8; ++i) val |= static_cast<uint64_t>(key[i]) << (i * 8);
  val += size;
  for (int i = 0; i < 8; ++i) key[i] = static_cast<uint8_t>((val >> (i * 8)) & 0xFFu);
}

static bool ValidateGameServerHeader(const uint8_t* body, size_t len) {
  if (len < 5 || body[2] != GAME_STATIC_SERVER_BYTE) return false;
  uint16_t op = static_cast<uint16_t>(body[0]) | (static_cast<uint16_t>(body[1]) << 8);
  uint16_t inv = static_cast<uint16_t>(body[3]) | (static_cast<uint16_t>(body[4]) << 8);
  return op == static_cast<uint16_t>(~inv);
}

static void AppendVisibleItemsJson(std::string& out, const std::vector<EquippedVisualItem>& items) {
  out += ",\"visibleItems\":[";
  for (size_t i = 0; i < items.size(); ++i) {
    if (i) out.push_back(',');
    char ib[128];
    std::snprintf(
      ib, sizeof(ib),
      "{\"slot\":%u,\"itemId\":%u,\"color\":%u}",
      items[i].slot, items[i].itemId, items[i].color
    );
    out += ib;
  }
  out.push_back(']');
}

static void ReadEquippedItemsBlock(ByteReader& r, std::vector<EquippedVisualItem>& outItems) {
  outItems.clear();
  if (r.Remaining() < 4) return;
  const uint32_t mask = r.ReadU32();
  for (int i = 0; i < 32; ++i) {
    const uint32_t bit = 1u << i;
    if ((mask & bit) != 0) {
      if (r.Remaining() < 20) break;
      const uint32_t itemId = r.ReadU32();
      const uint32_t godStoneId = r.ReadU32();
      (void)godStoneId;
      const uint32_t color = r.ReadU32();
      r.Skip(8);
      if (itemId != 0) {
        outItems.push_back({bit, itemId, color});
      }
    }
  }
}

static void AppendEntityAppearanceJson(std::string& out, const EntityAppearance& a) {
  if (!a.present) return;
  char buf[192];
  std::snprintf(
    buf, sizeof(buf),
    ",\"appearance\":{\"skinRGB\":%u,\"hairRGB\":%u,\"eyeRGB\":%u,\"lipRGB\":%u,\"face\":%u,\"hair\":%u,\"height\":%.4f}",
    a.skinRGB, a.hairRGB, a.eyeRGB, a.lipRGB, a.face, a.hair, a.height
  );
  out += buf;
}

struct DecodedItemBlobInfo {
  uint16_t clientMask = 0;
  uint64_t count = 1;
  std::string creator;
  uint32_t expireTime = 0;
  uint32_t tempExchangeTime = 0;
  uint64_t equippedSlotMask = 0;
  uint64_t allowedSlot1 = 0;
  uint64_t allowedSlot2 = 0;
  uint8_t soulBound = 0;
  uint8_t enchantLevel = 0;
  uint32_t skinTemplateId = 0;
  uint8_t optionalSockets = 0;
  uint8_t dyed = 0;
  uint32_t dyeRGB = 0;
  uint32_t godStoneId = 0;
  uint32_t buffSkillId = 0;
  uint32_t fusionTemplateId = 0;
  uint32_t chargePoints = 0;
};

static uint16_t DecodeNegCount16(uint16_t rawVal) {
  return (rawVal >= 0x8000u) ? static_cast<uint16_t>(0x10000u - rawVal) : rawVal;
}

static void ParseItemInfoBlob(ByteReader& r, DecodedItemBlobInfo& out) {
  if (r.Remaining() < 2) return;
  const uint16_t blobBytes = r.ReadU16();
  const size_t avail = std::min<size_t>(blobBytes, r.Remaining());
  const size_t blobEnd = r.pos + avail;

  while (r.pos < blobEnd) {
    const uint8_t tag = r.ReadU8();
    const size_t entryStart = r.pos;
    switch (tag) {
      case 0x00: { // GENERAL_INFO (33B + 2*creatorChars)
        out.clientMask = r.ReadU16();
        out.count = r.ReadU64();
        out.creator = r.ReadWStr();
        r.Skip(1);
        out.expireTime = r.ReadU32();
        r.Skip(4);
        out.tempExchangeTime = r.ReadU32();
        r.Skip(8);
        break;
      }
      case 0x01: // SLOTS_WEAPON (16B)
      case 0x04: // SLOTS_ACCESSORY (16B)
        out.allowedSlot1 = r.ReadU64();
        out.allowedSlot2 = r.ReadU64();
        break;
      case 0x02: { // SLOTS_ARMOR (20B)
        out.allowedSlot1 = r.ReadU64();
        r.Skip(8);
        out.dyed = r.ReadU8();
        const uint8_t cr = r.ReadU8(), cg = r.ReadU8(), cb = r.ReadU8();
        if (out.dyed) out.dyeRGB = (static_cast<uint32_t>(cr) << 16) | (static_cast<uint32_t>(cg) << 8) | cb;
        break;
      }
      case 0x03: { // SLOTS_SHIELD (20B)
        out.allowedSlot1 = r.ReadU64();
        out.dyed = r.ReadU8();
        const uint8_t cr = r.ReadU8(), cg = r.ReadU8(), cb = r.ReadU8();
        if (out.dyed) out.dyeRGB = (static_cast<uint32_t>(cr) << 16) | (static_cast<uint32_t>(cg) << 8) | cb;
        r.pos = std::min(blobEnd, entryStart + 20u);
        break;
      }
      case 0x06: // EQUIPPED_SLOT (8B)
        out.equippedSlotMask = r.ReadU64();
        break;
      case 0x07: // STIGMA_INFO (258B)
        r.pos = std::min(blobEnd, entryStart + 258u);
        break;
      case 0x08: // STIGMA_SHARD (4B)
        r.pos = std::min(blobEnd, entryStart + 4u);
        break;
      case 0x0A: // STAT_BONUSES (7B)
        r.pos = std::min(blobEnd, entryStart + 7u);
        break;
      case 0x0B: { // MANA_SOCKETS (441B)
        out.soulBound = r.ReadU8();
        out.enchantLevel = r.ReadU8();
        out.skinTemplateId = r.ReadU32();
        out.optionalSockets = r.ReadU8();
        r.Skip(24); // manastone masks & values
        out.godStoneId = r.ReadU32();
        const uint8_t dy = r.ReadU8();
        const uint8_t cr = r.ReadU8(), cg = r.ReadU8(), cb = r.ReadU8();
        if (dy) {
          out.dyed = 1;
          out.dyeRGB = (static_cast<uint32_t>(cr) << 16) | (static_cast<uint32_t>(cg) << 8) | cb;
        }
        if (entryStart + 64u <= blobEnd) {
          r.pos = entryStart + 60u;
          out.buffSkillId = r.ReadU32();
        }
        r.pos = std::min(blobEnd, entryStart + 441u);
        break;
      }
      case 0x0D: // SLOTS_WING (16B)
        out.allowedSlot1 = r.ReadU64();
        r.pos = std::min(blobEnd, entryStart + 16u);
        break;
      case 0x0E: { // COMPOSITE_ITEM (462B + mods * 7B)
        out.fusionTemplateId = r.ReadU32();
        if (out.fusionTemplateId != 0 && entryStart + 455u <= blobEnd) {
          r.pos = entryStart + 451u;
          const uint32_t modCount = std::min<uint32_t>(64u, r.ReadU32());
          r.pos = std::min(blobEnd, entryStart + 462u + static_cast<size_t>(modCount) * 7u);
        } else {
          r.pos = std::min(blobEnd, entryStart + 462u);
        }
        break;
      }
      case 0x10: // CONDITIONING_INFO (4B)
        out.chargePoints = r.ReadU32();
        break;
      case 0x12: // EXTRA_INFO (2B)
        r.pos = std::min(blobEnd, entryStart + 2u);
        break;
      default:
        r.pos = blobEnd;
        break;
    }
  }
  r.pos = blobEnd;
}

static void AppendDecodedItemJson(
  std::string& out, uint32_t objId, uint32_t templateId,
  const DecodedItemBlobInfo& b, uint16_t tailSlot, uint8_t isCloth
) {
  const bool equipped = (b.equippedSlotMask != 0) && (tailSlot == 0xFFFFu || tailSlot == 0u);
  const uint64_t effectiveSlot = equipped ? b.equippedSlotMask : static_cast<uint64_t>(tailSlot);
  char buf[384];
  std::snprintf(
    buf, sizeof(buf),
    "{\"objectId\":%u,\"templateId\":%u,\"count\":%llu,\"slot\":%llu,\"equipped\":%s,\"equippedSlotMask\":%llu,\"allowedSlot1\":%llu,\"allowedSlot2\":%llu,\"enchantLevel\":%u,\"soulBound\":%s,\"skinTemplateId\":%u,\"optionalSockets\":%u,\"dyed\":%s,\"dyeRGB\":%u,\"godStoneId\":%u,\"fusionTemplateId\":%u,\"chargePoints\":%u,\"isCloth\":%s,\"creator\":",
    objId, templateId,
    static_cast<unsigned long long>(b.count),
    static_cast<unsigned long long>(effectiveSlot),
    equipped ? "true" : "false",
    static_cast<unsigned long long>(b.equippedSlotMask),
    static_cast<unsigned long long>(b.allowedSlot1),
    static_cast<unsigned long long>(b.allowedSlot2),
    b.enchantLevel, b.soulBound ? "true" : "false", b.skinTemplateId, b.optionalSockets,
    b.dyed ? "true" : "false", b.dyeRGB, b.godStoneId, b.fusionTemplateId, b.chargePoints,
    isCloth ? "true" : "false"
  );
  out += buf;
  AppendJsonStr(out, b.creator);
  out.push_back('}');
}

static void FillSnapshotFromEntity(const WorldEntityState& e, WasmEntitySnapshot& snap) {
  snap.objectId = e.serverObjId;
  snap.localEntityId = e.localEntityId;
  snap.templateId = e.templateId;
  snap.l10nId = e.l10nId;
  snap.packedMeta =
    (e.isNpc ? 1u : 0u) |
    ((static_cast<uint32_t>(e.race) & 0xFu) << 1) |
    ((static_cast<uint32_t>(e.playerClass) & 0xFFu) << 5) |
    ((static_cast<uint32_t>(e.gender) & 0x3u) << 13) |
    ((static_cast<uint32_t>(e.hpPct) & 0xFFu) << 15) |
    ((static_cast<uint32_t>(e.glideFlag) & 0xFFu) << 23) |
    (e.appearance.present ? (1u << 31) : 0u);
  snap.packedState =
    static_cast<uint32_t>(e.heading) |
    (static_cast<uint32_t>(e.moveTypeMask) << 8) |
    (static_cast<uint32_t>(e.stateFlags) << 16) |
    (static_cast<uint32_t>(e.level) << 24);
  snap.x = e.x;
  snap.y = e.y;
  snap.z = e.z;
  snap.destX = e.destX;
  snap.destY = e.destY;
  snap.destZ = e.destZ;
  snap.vx = e.vx;
  snap.vy = e.vy;
  snap.vz = e.vz;
  snap.timestampMs = e.timestampMs;
}

static void SyncWorldSnapshotForEntity(WorldEntityState& e, bool spawnMetaChanged) {
  if (e.snapshotIdx == SIZE_MAX || e.snapshotIdx >= g_worldSnapshots.size() ||
      g_worldSnapshots[e.snapshotIdx].objectId != e.serverObjId) {
    e.snapshotIdx = g_worldSnapshots.size();
    g_worldSnapshots.emplace_back();
    spawnMetaChanged = true;
  }
  if (e.timestampMs == 0) e.timestampMs = GetNetTimeMs();
  FillSnapshotFromEntity(e, g_worldSnapshots[e.snapshotIdx]);
  ++g_worldSnapshotSeq;
  if (spawnMetaChanged) ++g_worldSpawnSeq;
}

static void RemoveWorldSnapshotByObjId(uint32_t objId) {
  auto it = g_worldEntities.find(objId);
  if (it == g_worldEntities.end()) return;
  const size_t idx = it->second.snapshotIdx;
  if (it->second.localEntityId >= 0) {
    g_worldIdGen.Remove(static_cast<WORD>(it->second.localEntityId));
  }
  if (idx < g_worldSnapshots.size() && g_worldSnapshots[idx].objectId == objId) {
    const size_t lastIdx = g_worldSnapshots.size() - 1;
    if (idx != lastIdx) {
      g_worldSnapshots[idx] = g_worldSnapshots[lastIdx];
      auto movedIt = g_worldEntities.find(g_worldSnapshots[idx].objectId);
      if (movedIt != g_worldEntities.end()) movedIt->second.snapshotIdx = idx;
    }
    g_worldSnapshots.pop_back();
  }
  g_worldEntities.erase(it);
  ++g_worldSnapshotSeq;
  ++g_worldSpawnSeq;
}

static uint32_t WrapLoginTx(const std::vector<uint8_t>& plainPayload) {
  const size_t paddedLen = ((plainPayload.size() + 8 + 7) / 8) * 8;
  std::vector<uint8_t> enc(paddedLen, 0);
  if (!plainPayload.empty()) std::memcpy(enc.data(), plainPayload.data(), plainPayload.size());
  if (paddedLen >= 8) {
    uint32_t compXor = 0;
    for (size_t i = 0; i + 8 < paddedLen; i += 4) {
      compXor ^= AionBlowfish::ReadLE32(enc.data() + i);
    }
    AionBlowfish::WriteLE32(enc.data() + paddedLen - 8, compXor);
    AionBlowfish::WriteLE32(enc.data() + paddedLen - 4, 0u);
  } else {
    LoginAppendChecksum(enc.data(), paddedLen);
  }
  g_loginBf.Cipher(enc.data(), paddedLen);

  const uint16_t totalLen = static_cast<uint16_t>(paddedLen + 2);
  g_txFrame.resize(totalLen);
  g_txFrame[0] = static_cast<uint8_t>(totalLen & 0xFF);
  g_txFrame[1] = static_cast<uint8_t>((totalLen >> 8) & 0xFF);
  std::memcpy(g_txFrame.data() + 2, enc.data(), paddedLen);
  return static_cast<uint32_t>(g_txFrame.size());
}

static uint32_t WrapGameWireTx(uint16_t wireOp, const std::vector<uint8_t>& payload) {
  const uint16_t invOp = static_cast<uint16_t>(~wireOp);
  const size_t bodySize = 5 + payload.size();
  std::vector<uint8_t> buf(bodySize);
  buf[0] = static_cast<uint8_t>(wireOp & 0xFF);
  buf[1] = static_cast<uint8_t>((wireOp >> 8) & 0xFF);
  buf[2] = GAME_STATIC_CLIENT_BYTE;
  buf[3] = static_cast<uint8_t>(invOp & 0xFF);
  buf[4] = static_cast<uint8_t>((invOp >> 8) & 0xFF);
  if (!payload.empty()) std::memcpy(buf.data() + 5, payload.data(), payload.size());

  if (g_gameKeyReady) {
    buf[0] ^= g_gameClientKey[0];
    uint8_t prev = buf[0];
    for (size_t i = 1; i < bodySize; ++i) {
      buf[i] ^= static_cast<uint8_t>(STATIC_GAME_KEY[i & 63]) ^ g_gameClientKey[i & 7] ^ prev;
      prev = buf[i];
    }
    IncrementGameKey(g_gameClientKey, bodySize);
  }

  const uint16_t totalLen = static_cast<uint16_t>(bodySize + 2);
  g_txFrame.resize(totalLen);
  g_txFrame[0] = static_cast<uint8_t>(totalLen & 0xFF);
  g_txFrame[1] = static_cast<uint8_t>((totalLen >> 8) & 0xFF);
  std::memcpy(g_txFrame.data() + 2, buf.data(), bodySize);
  return static_cast<uint32_t>(g_txFrame.size());
}

static uint32_t WrapGameTx(uint16_t op, const std::vector<uint8_t>& payload) {
  return WrapGameWireTx(EncodeClientOp(op), payload);
}

static uint32_t WrapChatTx(uint8_t op, const std::vector<uint8_t>& payload) {
  const uint16_t totalLen = static_cast<uint16_t>(3u + payload.size());
  g_txFrame.resize(totalLen);
  g_txFrame[0] = static_cast<uint8_t>(totalLen & 0xFF);
  g_txFrame[1] = static_cast<uint8_t>((totalLen >> 8) & 0xFF);
  g_txFrame[2] = op;
  if (!payload.empty()) std::memcpy(g_txFrame.data() + 3, payload.data(), payload.size());
  return static_cast<uint32_t>(g_txFrame.size());
}

} // namespace

void NetSystemReset() {
  NetLoginReset();
  NetGameReset();
  g_txFrame.clear();
  g_lastEventJson = "{}";
  g_statusSummary = "OFFLINE";
}

void NetLoginReset() {
  g_loginBf.UpdateKey(STATIC_LOGIN_BLOWFISH_KEY, 16);
  g_loginFirstPacket = true;
  g_loginSessionId = 0;
  g_loginAuthed = false;
  g_accountId = 0;
  g_loginOk = 0;
  g_playOk1 = 0;
  g_playOk2 = 0;
  std::memset(g_rsaModulus, 0, sizeof(g_rsaModulus));
  std::memset(g_loginBlowfishKey, 0, sizeof(g_loginBlowfishKey));
  g_statusSummary = "LOGIN_READY";
}

bool NetLoginDecryptServerPacket(const uint8_t* bodyData, size_t bodyLen) {
  if (!bodyData || bodyLen < 8 || (bodyLen & 7) != 0) return false;
  std::vector<uint8_t> plain(bodyData, bodyData + bodyLen);
  g_loginBf.Decipher(plain.data(), plain.size());

  if (g_loginFirstPacket) {
    LoginDecXORPass(plain.data(), plain.size());
    g_loginFirstPacket = false;
    ByteReader r{plain.data(), plain.size(), 0};
    const uint8_t op = r.ReadU8();
    if (op != 0x00 || r.Remaining() < 168) {
      GetWebCrySystem()->GetWebLog()->LogError("CryNet Login SM_INIT invalid (op=0x%02X rem=%u)", op, (unsigned)r.Remaining());
      return false;
    }
    g_loginSessionId = r.ReadU32();
    const uint32_t proto = r.ReadU32();
    uint8_t scrambled[128] = {0};
    std::memcpy(scrambled, plain.data() + r.pos, 128);
    r.Skip(128);
    r.Skip(16); // zeros
    std::memcpy(g_loginBlowfishKey, plain.data() + r.pos, 16);
    UnscrambleRsaModulus(scrambled, g_rsaModulus);
    g_loginBf.UpdateKey(g_loginBlowfishKey, 16);

    char msg[160];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_INIT\",\"sessionId\":%u,\"protocol\":%u}", g_loginSessionId, proto);
    g_lastEventJson = msg;
    g_statusSummary = "SM_INIT";
    GetWebCrySystem()->GetWebLog()->Log("CryNet Login SM_INIT sid=%u proto=0x%X", g_loginSessionId, proto);
    return true;
  }

  if (!LoginVerifyChecksum(plain.data(), plain.size())) {
    GetWebCrySystem()->GetWebLog()->LogError("CryNet Login bad checksum (len=%u)", (unsigned)plain.size());
    return false;
  }

  ByteReader r{plain.data(), plain.size(), 0};
  const uint8_t op = r.ReadU8();
  if (op == 0x0B) { // SM_AUTH_GG
    uint32_t sid = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_AUTH_GG\",\"sessionId\":%u}", sid);
    g_lastEventJson = msg;
    g_statusSummary = "GG_AUTHED";
  } else if (op == 0x03) { // SM_LOGIN_OK
    g_accountId = r.ReadU32();
    g_loginOk = r.ReadU32();
    g_loginAuthed = true;
    char msg[128];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_LOGIN_OK\",\"accountId\":%u,\"loginOk\":%u}", g_accountId, g_loginOk);
    g_lastEventJson = msg;
    g_statusSummary = "LOGIN_OK";
  } else if (op == 0x01 || op == 0x06) { // SM_LOGIN_FAIL / SM_PLAY_FAIL
    uint32_t reason = r.ReadU8();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"%s\",\"reason\":%u}", op == 0x01 ? "SM_LOGIN_FAIL" : "SM_PLAY_FAIL", reason);
    g_lastEventJson = msg;
    g_statusSummary = op == 0x01 ? "LOGIN_FAIL" : "PLAY_FAIL";
  } else if (op == 0x04) { // SM_SERVER_LIST
    uint8_t count = r.ReadU8();
    uint8_t lastServer = r.ReadU8();
    std::string out = "{\"type\":\"SM_SERVER_LIST\",\"lastServer\":" + std::to_string(lastServer) + ",\"servers\":[";
    std::vector<uint8_t> ids;
    struct GsRow { uint8_t id; char ip[32]; uint32_t port; uint8_t age; uint8_t pvp; uint16_t cur; uint16_t load; uint8_t status; uint32_t bits; };
    std::vector<GsRow> rows;
    for (uint8_t i = 0; i < count && r.Remaining() >= 22; ++i) {
      GsRow g{};
      g.id = r.ReadU8();
      uint8_t ip0 = r.ReadU8(), ip1 = r.ReadU8(), ip2 = r.ReadU8(), ip3 = r.ReadU8();
      std::snprintf(g.ip, sizeof(g.ip), "%u.%u.%u.%u", ip0, ip1, ip2, ip3);
      g.port = r.ReadU32();
      g.age = r.ReadU8();
      g.pvp = r.ReadU8();
      g.cur = r.ReadU16();
      g.load = r.ReadU16();
      g.status = r.ReadU8();
      g.bits = r.ReadU32();
      r.Skip(1);
      rows.push_back(g);
    }
    uint16_t cntBlockLen = r.Remaining() >= 2 ? r.ReadU16() : 0;
    uint8_t cntFlag = (cntBlockLen >= 1 && r.Remaining() >= 1) ? r.ReadU8() : 0;
    std::vector<uint8_t> charCounts(256, 0);
    if (cntBlockLen > 1 && cntFlag == 0x01) {
      for (uint16_t k = 1; k < cntBlockLen && k < 256 && r.Remaining() >= 1; ++k) {
        charCounts[k] = r.ReadU8();
      }
    }
    for (size_t i = 0; i < rows.size(); ++i) {
      const auto& g = rows[i];
      if (i) out.push_back(',');
      char rowJson[256];
      std::snprintf(
        rowJson, sizeof(rowJson),
        "{\"id\":%u,\"ip\":\"%s\",\"port\":%u,\"ageLimit\":%u,\"pvp\":%s,\"curPlayers\":%u,\"loadLevel\":%u,\"online\":%s,\"bits\":%u,\"charCount\":%u}",
        g.id, g.ip, g.port, g.age, g.pvp ? "true" : "false", g.cur, g.load, g.status ? "true" : "false", g.bits, charCounts[g.id]
      );
      out += rowJson;
    }
    out += "]}";
    g_lastEventJson = std::move(out);
    g_statusSummary = "SERVER_LIST";
  } else if (op == 0x07) { // SM_PLAY_OK
    g_playOk1 = r.ReadU32();
    g_playOk2 = r.ReadU32();
    g_selectedServerId = r.ReadU8();
    char msg[128];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_PLAY_OK\",\"playOk1\":%u,\"playOk2\":%u,\"serverId\":%u}", g_playOk1, g_playOk2, g_selectedServerId);
    g_lastEventJson = msg;
    g_statusSummary = "PLAY_OK";
  } else {
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_LOGIN_OP\",\"opcode\":%u}", op);
    g_lastEventJson = msg;
  }
  return true;
}

uint32_t NetLoginBuildAuthGG() {
  ByteWriter w;
  w.WriteU8(0x07);
  w.WriteU32(g_loginSessionId);
  w.WriteZeros(27);
  return WrapLoginTx(w.buf);
}

uint32_t NetLoginBuildLoginPacket(const char* username, const char* password) {
  uint8_t rsaPlain[128] = {0};
  if (username) {
    size_t ulen = std::min<size_t>(std::strlen(username), 31);
    std::memcpy(rsaPlain + 64, username, ulen);
  }
  if (password) {
    size_t plen = std::min<size_t>(std::strlen(password), 27);
    std::memcpy(rsaPlain + 96, password, plen);
  }
  // WebPort marker ncotp = 0x57454250 ("WEBP"), recognized by CM_LOGIN.java
  AionBlowfish::WriteLE32(rsaPlain + 0x7c, 0x57454250u);

  uint8_t rsaCipher[128] = {0};
  RsaEncrypt65537BE(rsaPlain, g_rsaModulus, rsaCipher);

  ByteWriter w;
  w.WriteU8(0x00);
  w.WriteU32(g_loginSessionId);
  w.WriteBytes(rsaCipher, 128);
  w.WriteZeros(16);
  return WrapLoginTx(w.buf);
}

uint32_t NetLoginBuildServerListPacket() {
  ByteWriter w;
  w.WriteU8(0x05);
  w.WriteU32(g_accountId);
  w.WriteU32(g_loginOk);
  w.WriteZeros(15);
  return WrapLoginTx(w.buf);
}

uint32_t NetLoginBuildPlayPacket(uint8_t serverId) {
  g_selectedServerId = serverId;
  ByteWriter w;
  w.WriteU8(0x02);
  w.WriteU32(g_accountId);
  w.WriteU32(g_loginOk);
  w.WriteU8(serverId);
  w.WriteZeros(14);
  return WrapLoginTx(w.buf);
}

void NetGameReset() {
  g_gameKeyReady = false;
  g_inGame = false;
  g_selectedWorldId = 0;
  std::memset(g_gameServerKey, 0, sizeof(g_gameServerKey));
  std::memset(g_gameClientKey, 0, sizeof(g_gameClientKey));
  g_worldEntities.clear();
  g_worldSnapshots.clear();
  g_worldSnapshotSeq = 0;
  g_worldSpawnSeq = 0;
  g_worldIdGen.Reset();
  g_worldEntitiesLazyJson = "[]";
}

bool NetGameDecryptServerPacket(const uint8_t* bodyData, size_t bodyLen) {
  if (!bodyData || bodyLen < 5) return false;
  std::vector<uint8_t> plain(bodyData, bodyData + bodyLen);

  if (g_gameKeyReady) {
    uint8_t prev = plain[0];
    plain[0] ^= g_gameServerKey[0];
    for (size_t i = 1; i < plain.size(); ++i) {
      uint8_t curr = plain[i];
      plain[i] = static_cast<uint8_t>(curr ^ STATIC_GAME_KEY[i & 63] ^ g_gameServerKey[i & 7] ^ prev);
      prev = curr;
    }
    if (!ValidateGameServerHeader(plain.data(), plain.size())) {
      GetWebCrySystem()->GetWebLog()->LogError("CryNet Game packet validation failed (len=%u)", (unsigned)plain.size());
      return false;
    }
    IncrementGameKey(g_gameServerKey, plain.size());
  } else {
    if (!ValidateGameServerHeader(plain.data(), plain.size())) {
      GetWebCrySystem()->GetWebLog()->LogError("CryNet Game unencrypted header invalid (len=%u)", (unsigned)plain.size());
      return false;
    }
  }

  ByteReader r{plain.data(), plain.size(), 0};
  const uint16_t wireOp = r.ReadU16();
  r.Skip(3); // static code (0x65) + flipped op
  const uint16_t op = DecodeServerOp(wireOp);

  if (op == 71) { // SM_KEY (0x47)
    const uint32_t encKey = r.ReadU32();
    const uint32_t baseKey = (encKey - 0x3FF2CC87u) ^ 0xCD92E451u;
    const uint8_t suffix[4] = {0xa1, 0x6c, 0x54, 0x87};
    for (int i = 0; i < 4; ++i) {
      uint8_t b = static_cast<uint8_t>((baseKey >> (i * 8)) & 0xFFu);
      g_gameServerKey[i] = b;
      g_gameClientKey[i] = b;
      g_gameServerKey[4 + i] = suffix[i];
      g_gameClientKey[4 + i] = suffix[i];
    }
    g_gameKeyReady = true;
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_KEY\",\"baseKey\":%u}", baseKey);
    g_lastEventJson = msg;
    g_statusSummary = "GAME_KEY_READY";
    GetWebCrySystem()->GetWebLog()->Log("CryNet Game SM_KEY ready (baseKey=0x%08X)", baseKey);
    return true;
  }

  if (op == 0) { // SM_VERSION_CHECK
    uint8_t okCode = r.ReadU8();
    uint8_t gsId = r.ReadU8();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_VERSION_CHECK\",\"ok\":%s,\"serverId\":%u}", okCode == 0 ? "true" : "false", gsId);
    g_lastEventJson = msg;
    g_statusSummary = okCode == 0 ? "GS_VERSION_OK" : "GS_VERSION_FAIL";
  } else if (op == 1 && r.Remaining() >= 104) { // SM_STATS_INFO
    uint32_t objId = r.ReadU32();
    r.Skip(28); // gameTime + 12*u16 base stats/resists
    uint16_t level = r.ReadU16();
    r.Skip(6); // 3*u16
    uint64_t expNeed = r.ReadU64();
    uint64_t expRec = r.ReadU64();
    uint64_t expShown = r.ReadU64();
    r.Skip(4);
    uint32_t maxHp = r.ReadU32();
    uint32_t hp = r.ReadU32();
    uint32_t maxMp = r.ReadU32();
    uint32_t mp = r.ReadU32();
    uint16_t maxDp = r.ReadU16();
    uint16_t dp = r.ReadU16();
    uint32_t maxSp = r.ReadU32();
    uint32_t sp = r.ReadU32();
    uint32_t maxFp = r.ReadU32();
    uint32_t fp = r.ReadU32();
    char msg[384];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_STATS_INFO\",\"objectId\":%u,\"level\":%u,\"exp\":%llu,\"maxExp\":%llu,\"recoverableExp\":%llu,\"hp\":%u,\"maxHp\":%u,\"mp\":%u,\"maxMp\":%u,\"dp\":%u,\"maxDp\":%u,\"sp\":%u,\"maxSp\":%u,\"fp\":%u,\"maxFp\":%u}",
      objId, level,
      static_cast<unsigned long long>(expShown),
      static_cast<unsigned long long>(expNeed),
      static_cast<unsigned long long>(expRec),
      hp, maxHp, mp, maxMp, dp, maxDp, sp, maxSp, fp, maxFp
    );
    g_lastEventJson = msg;
  } else if (op == 198) { // SM_L2AUTH_LOGIN_CHECK (0xC6)
    uint32_t res = r.ReadU32();
    if (r.Remaining() >= 1283) r.Skip(1283);
    else if (r.Remaining() >= 579) r.Skip(579);
    std::string acc = r.ReadWStr();
    std::string out = "{\"type\":\"SM_L2AUTH_LOGIN_CHECK\",\"ok\":";
    out += (res == 0 ? "true" : "false");
    out += ",\"accountName\":";
    AppendJsonStr(out, acc);
    out.push_back('}');
    g_lastEventJson = std::move(out);
    g_statusSummary = res == 0 ? "GS_AUTHED" : "GS_AUTH_FAIL";
  } else if (op == 199) { // SM_CHARACTER_LIST (0xC7)
    uint8_t listType = r.ReadU8();
    uint32_t playOk2 = r.ReadU32();
    (void)playOk2;
    r.Skip(5);
    uint8_t count = r.ReadU8();
    std::string out = "{\"type\":\"SM_CHARACTER_LIST\",\"listType\":" + std::to_string(listType) + ",\"characters\":[";
    for (uint8_t i = 0; i < count && r.Remaining() >= 760; ++i) {
      uint32_t charId = r.ReadU32();
      std::string charName = r.ReadFixedWStr(25); // 52B
      uint32_t gender = r.ReadU32();
      uint32_t race = r.ReadU32();
      uint32_t classId = r.ReadU32();
      // PlayerAppearance (76B, AbstractPlayerInfoPacket.writePlayerInfo): voice, skin/hair/eye/lip RGB,
      // face (C), hair (H), 49 face/body sliders (C), height (F)
      const uint32_t voice = r.ReadU32();
      const uint32_t skinRGB = r.ReadU32();
      const uint32_t hairRGB = r.ReadU32();
      const uint32_t eyeRGB = r.ReadU32();
      const uint32_t lipRGB = r.ReadU32();
      const uint32_t face = r.ReadU8();
      const uint32_t hair = r.ReadU16();
      uint8_t sliders[49] = {0};
      for (int si = 0; si < 49; ++si) {
        sliders[si] = r.ReadU8();
      }
      const float height = r.ReadF32();
      r.Skip(4);  // raceSex
      uint32_t mapId = r.ReadU32();
      float cx = r.ReadF32(), cy = r.ReadF32(), cz = r.ReadF32();
      r.Skip(4); // heading
      uint32_t level = r.ReadU32();
      r.Skip(4); // titleId
      r.Skip(86 + 2 + 4); // legion + isLegionMember + lastOnline
      // Classic 5.0 AbstractPlayerInfoPacket visibleItems: 340B fixed block (up to 20 x 17B entries)
      std::vector<EquippedVisualItem> visItems;
      for (int slotIdx = 0; slotIdx < 20; ++slotIdx) {
        const uint8_t slotType = r.ReadU8();
        const uint32_t itemId = r.ReadU32();
        const uint32_t godStoneId = r.ReadU32();
        (void)godStoneId;
        const uint32_t color = r.ReadU32();
        const uint32_t unk = r.ReadU32();
        (void)unk;
        if (itemId != 0) {
          visItems.push_back({static_cast<uint32_t>(slotType), itemId, color});
        }
      }
      const uint32_t creationDate = r.ReadU32();
      const uint32_t deletionTime = r.ReadU32();
      r.Skip(2 + 2 + 8 + 8 + 100 + 4 + 4 + 12); // settings/mail/padding
      r.Skip(4); // banStart
      uint32_t banEnd = r.ReadU32();
      if (banEnd > 0) (void)r.ReadWStr();
      else r.Skip(2);

      if (i) out.push_back(',');
      char row[256];
      std::snprintf(
        row, sizeof(row),
        "{\"objectId\":%u,\"gender\":%u,\"race\":%u,\"classId\":%u,\"mapId\":%u,\"level\":%u,\"creationDate\":%u,\"deletionTime\":%u,\"x\":%.2f,\"y\":%.2f,\"z\":%.2f,\"name\":",
        charId, gender, race, classId, mapId, level, creationDate, deletionTime, cx, cy, cz
      );
      out += row;
      AppendJsonStr(out, charName);
      char app[240];
      std::snprintf(
        app, sizeof(app),
        ",\"appearance\":{\"voice\":%u,\"skinRGB\":%u,\"hairRGB\":%u,\"eyeRGB\":%u,\"lipRGB\":%u,\"face\":%u,\"hair\":%u,\"tattoo\":%u,\"faceContour\":%u,\"expression\":%u,\"faceExpression\":%u,\"height\":%.4f,\"sliders\":[",
        voice, skinRGB, hairRGB, eyeRGB, lipRGB, face, hair, sliders[0], sliders[1], sliders[2], sliders[3], height
      );
      out += app;
      for (int si = 0; si < 49; ++si) {
        if (si) out.push_back(',');
        out += std::to_string(sliders[si]);
      }
      out += "]}";
      AppendVisibleItemsJson(out, visItems);
      out.push_back('}');
    }
    out += "]}";
    g_lastEventJson = std::move(out);
    g_statusSummary = "CHAR_LIST";
  } else if (op == 176) { // SM_CHARACTER_SELECT (S_2ND_PASSWORD)
    const uint8_t mode = r.Remaining() >= 1 ? r.ReadU8() : 0;
    if (mode == 2 && r.Remaining() >= 11) {
      const uint16_t msgType = r.ReadU16();
      const uint8_t isWrong = r.ReadU8();
      const uint32_t wrongCount = r.ReadU32();
      const uint32_t maxWrong = r.ReadU32();
      char msg[192];
      std::snprintf(
        msg, sizeof(msg),
        "{\"type\":\"SM_CHARACTER_SELECT\",\"mode\":%u,\"messageType\":%u,\"wrong\":%s,\"wrongCount\":%u,\"maxWrong\":%u}",
        mode, msgType, isWrong ? "true" : "false", wrongCount, maxWrong
      );
      g_lastEventJson = msg;
    } else {
      char msg[96];
      std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_CHARACTER_SELECT\",\"mode\":%u}", mode);
      g_lastEventJson = msg;
    }
  } else if (op == 233) { // SM_NICKNAME_CHECK_RESPONSE (0x00E9)
    const uint8_t code = r.Remaining() >= 1 ? r.ReadU8() : 0;
    char msg[96];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_NICKNAME_CHECK_RESPONSE\",\"code\":%u,\"available\":%s}",
      code, code == 0 ? "true" : "false"
    );
    g_lastEventJson = msg;
  } else if (op == 200) { // SM_CREATE_CHARACTER (0xC8)
    uint32_t code = r.ReadU32();
    std::string out = "{\"type\":\"SM_CREATE_CHARACTER\",\"code\":" + std::to_string(code);
    if (code == 0 && r.Remaining() >= 170) {
      uint32_t charId = r.ReadU32();
      std::string charName = r.ReadFixedWStr(25);
      uint32_t gender = r.ReadU32();
      uint32_t race = r.ReadU32();
      uint32_t classId = r.ReadU32();
      const uint32_t voice = r.ReadU32();
      const uint32_t skinRGB = r.ReadU32();
      const uint32_t hairRGB = r.ReadU32();
      const uint32_t eyeRGB = r.ReadU32();
      const uint32_t lipRGB = r.ReadU32();
      const uint32_t face = r.ReadU8();
      const uint32_t hair = r.ReadU16();
      uint8_t sliders[49] = {0};
      for (int si = 0; si < 49; ++si) sliders[si] = r.ReadU8();
      const float height = r.ReadF32();
      r.Skip(4); // raceSex
      uint32_t mapId = r.ReadU32();
      float cx = r.ReadF32(), cy = r.ReadF32(), cz = r.ReadF32();
      r.Skip(4);
      uint32_t level = r.ReadU32();
      std::vector<EquippedVisualItem> visItems;
      if (r.Remaining() >= (4 + 86 + 2 + 4 + 340)) {
        r.Skip(4 + 86 + 2 + 4); // titleId + legion + isLegionMember + lastOnline
        for (int slotIdx = 0; slotIdx < 20; ++slotIdx) {
          const uint8_t slotType = r.ReadU8();
          const uint32_t itemId = r.ReadU32();
          const uint32_t godStoneId = r.ReadU32();
          (void)godStoneId;
          const uint32_t color = r.ReadU32();
          const uint32_t unk = r.ReadU32();
          (void)unk;
          if (itemId != 0) {
            visItems.push_back({static_cast<uint32_t>(slotType), itemId, color});
          }
        }
      }
      char row[256];
      std::snprintf(
        row, sizeof(row),
        ",\"character\":{\"objectId\":%u,\"gender\":%u,\"race\":%u,\"classId\":%u,\"mapId\":%u,\"level\":%u,\"x\":%.2f,\"y\":%.2f,\"z\":%.2f,\"name\":",
        charId, gender, race, classId, mapId, level, cx, cy, cz
      );
      out += row;
      AppendJsonStr(out, charName);
      char app[240];
      std::snprintf(
        app, sizeof(app),
        ",\"appearance\":{\"voice\":%u,\"skinRGB\":%u,\"hairRGB\":%u,\"eyeRGB\":%u,\"lipRGB\":%u,\"face\":%u,\"hair\":%u,\"tattoo\":%u,\"faceContour\":%u,\"expression\":%u,\"faceExpression\":%u,\"height\":%.4f,\"sliders\":[",
        voice, skinRGB, hairRGB, eyeRGB, lipRGB, face, hair, sliders[0], sliders[1], sliders[2], sliders[3], height
      );
      out += app;
      for (int si = 0; si < 49; ++si) {
        if (si) out.push_back(',');
        out += std::to_string(sliders[si]);
      }
      out += "]}";
      AppendVisibleItemsJson(out, visItems);
      out.push_back('}');
    }
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 201) { // SM_DELETE_CHARACTER (0xC9)
    uint32_t code = r.ReadU32();
    uint32_t objId = r.ReadU32();
    uint32_t delTime = r.ReadU32();
    char msg[128];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_DELETE_CHARACTER\",\"code\":%u,\"objectId\":%u,\"deletionTime\":%u}", code, objId, delTime);
    g_lastEventJson = msg;
  } else if (op == 15) { // SM_PLAYER_SPAWN (S_WORLD 0x0F)
    g_selectedWorldId = r.ReadU32();
    r.Skip(4 + 5);
    float wx = r.ReadF32(), wy = r.ReadF32(), wz = r.ReadF32();
    uint8_t heading = r.ReadU8();
    g_inGame = true;
    char msg[160];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_PLAYER_SPAWN\",\"worldId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"heading\":%u}", g_selectedWorldId, wx, wy, wz, heading);
    g_lastEventJson = msg;
    g_statusSummary = "IN_WORLD";
  } else if (op == 32) { // SM_PLAYER_INFO
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint32_t objId = r.ReadU32();
    uint32_t tplId = r.ReadU32();
    r.Skip(4 + 13 + 3 + 1 + 3 + 1);
    uint8_t race = r.ReadU8();
    uint8_t cls = r.ReadU8();
    uint8_t gender = r.ReadU8();
    r.Skip(1 + 9);
    uint8_t heading = r.ReadU8();
    std::string name = r.ReadWStr();

    auto& ent = g_worldEntities[objId];
    if (ent.localEntityId < 0) ent.localEntityId = static_cast<int32_t>(g_worldIdGen.GetNewDynamic());
    ent.serverObjId = objId;
    ent.isNpc = false;
    ent.templateId = tplId;
    ent.l10nId = 0;
    ent.name = name;
    ent.race = race;
    ent.playerClass = cls;
    ent.gender = gender;
    ent.x = x;
    ent.y = y;
    ent.z = z;
    ent.destX = x;
    ent.destY = y;
    ent.destZ = z;
    ent.vx = 0.0f;
    ent.vy = 0.0f;
    ent.vz = 0.0f;
    ent.heading = heading;
    ent.moveTypeMask = 0;
    ent.glideFlag = 0;
    ent.stateFlags = 0;
    ent.timestampMs = GetNetTimeMs();
    // Read trailing title/legion + hpPct + equippedItems block per SM_PLAYER_INFO.java
    if (r.Remaining() >= 18) {
      r.Skip(6);  // titleId + mentorFlag + castingSkillId
      r.Skip(10); // legionId + emblem
      (void)r.ReadWStr(); // legionName
      if (r.Remaining() >= 8) {
        r.Skip(4); // hpPct u32
        ReadEquippedItemsBlock(r, ent.visibleItems);
      }
    }
    if (r.Remaining() >= 72) {
      ent.appearance.skinRGB = r.ReadU32();
      ent.appearance.hairRGB = r.ReadU32();
      ent.appearance.eyeRGB = r.ReadU32();
      ent.appearance.lipRGB = r.ReadU32();
      ent.appearance.face = r.ReadU8();
      ent.appearance.hair = r.ReadU16();
      r.Skip(48); // 48 face/body sliders written by AionServerPacket::writeAppearance()
      (void)r.ReadU8(); // voice
      ent.appearance.height = r.ReadF32();
      ent.appearance.present = true;
    }
    SyncWorldSnapshotForEntity(ent, true);

    std::string out = "{\"type\":\"SM_PLAYER_INFO\",\"objectId\":" + std::to_string(objId) +
      ",\"entityId\":" + std::to_string(ent.localEntityId) +
      ",\"race\":" + std::to_string(race) + ",\"classId\":" + std::to_string(cls) + ",\"gender\":" + std::to_string(gender) +
      ",\"x\":" + std::to_string(x) + ",\"y\":" + std::to_string(y) + ",\"z\":" + std::to_string(z) +
      ",\"heading\":" + std::to_string(heading) + ",\"name\":";
    AppendJsonStr(out, name);
    AppendEntityAppearanceJson(out, ent.appearance);
    AppendVisibleItemsJson(out, ent.visibleItems);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 36 && r.Remaining() >= 12) { // SM_UPDATE_PLAYER_APPEARANCE (S_WIELD)
    uint32_t objId = r.ReadU32();
    r.Skip(4);
    std::vector<EquippedVisualItem> items;
    ReadEquippedItemsBlock(r, items);
    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      it->second.visibleItems = items;
      SyncWorldSnapshotForEntity(it->second, true);
    }
    std::string out = "{\"type\":\"SM_UPDATE_PLAYER_APPEARANCE\",\"objectId\":" + std::to_string(objId);
    AppendVisibleItemsJson(out, items);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 14) { // SM_NPC_INFO
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint32_t objId = r.ReadU32();
    uint32_t tplId = r.ReadU32();
    r.Skip(4 + 1 + 2);
    uint8_t heading = r.ReadU8();
    uint32_t l10nId = r.ReadU32();
    r.Skip(4 + 2 + 1 + 4 + 4);
    (void)r.ReadWStr(); // masterName
    uint8_t hpPct = r.ReadU8();
    r.Skip(4);
    uint8_t lvl = r.ReadU8();

    auto& ent = g_worldEntities[objId];
    if (ent.localEntityId < 0) ent.localEntityId = static_cast<int32_t>(g_worldIdGen.GetNewDynamic());
    ent.serverObjId = objId;
    ent.isNpc = true;
    ent.templateId = tplId;
    ent.l10nId = l10nId;
    ent.hpPct = hpPct;
    ent.level = lvl;
    ent.x = x;
    ent.y = y;
    ent.z = z;
    ent.destX = x;
    ent.destY = y;
    ent.destZ = z;
    ent.vx = 0.0f;
    ent.vy = 0.0f;
    ent.vz = 0.0f;
    ent.heading = heading;
    ent.moveTypeMask = 0;
    ent.glideFlag = 0;
    ent.stateFlags = 0;
    ent.timestampMs = GetNetTimeMs();
    // Never invent synthetic "NPC #..." labels here; resolve real localized names from client_npcs.xml + Strings.pak.
    SyncWorldSnapshotForEntity(ent, true);

    std::string out = "{\"type\":\"SM_NPC_INFO\",\"objectId\":" + std::to_string(objId) +
      ",\"entityId\":" + std::to_string(ent.localEntityId) +
      ",\"templateId\":" + std::to_string(tplId) + ",\"l10nId\":" + std::to_string(l10nId) +
      ",\"level\":" + std::to_string(lvl) + ",\"hpPct\":" + std::to_string(hpPct) +
      ",\"heading\":" + std::to_string(heading) +
      ",\"x\":" + std::to_string(x) + ",\"y\":" + std::to_string(y) + ",\"z\":" + std::to_string(z) + "}";
    g_lastEventJson = std::move(out);
  } else if (op == 3 && r.Remaining() >= 8) { // SM_STATUPDATE_HP
    uint32_t hp = r.ReadU32();
    uint32_t maxHp = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_STATUPDATE_HP\",\"hp\":%u,\"maxHp\":%u}", hp, maxHp);
    g_lastEventJson = msg;
  } else if (op == 4 && r.Remaining() >= 8) { // SM_STATUPDATE_MP
    uint32_t mp = r.ReadU32();
    uint32_t maxMp = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_STATUPDATE_MP\",\"mp\":%u,\"maxMp\":%u}", mp, maxMp);
    g_lastEventJson = msg;
  } else if (op == 6 && r.Remaining() >= 2) { // SM_STATUPDATE_DP
    uint16_t dp = r.ReadU16();
    char msg[64];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_STATUPDATE_DP\",\"dp\":%u}", dp);
    g_lastEventJson = msg;
  } else if (op == 8 && r.Remaining() >= 40) { // SM_STATUPDATE_EXP
    uint64_t curExp = r.ReadU64();
    uint64_t recExp = r.ReadU64();
    uint64_t maxExp = r.ReadU64();
    uint64_t curBoost = r.ReadU64();
    uint64_t maxBoost = r.ReadU64();
    std::string out = "{\"type\":\"SM_STATUPDATE_EXP\",\"exp\":" + std::to_string(curExp) +
      ",\"recoverableExp\":" + std::to_string(recExp) +
      ",\"maxExp\":" + std::to_string(maxExp) +
      ",\"curBoostExp\":" + std::to_string(curBoost) +
      ",\"maxBoostExp\":" + std::to_string(maxBoost) + "}";
    g_lastEventJson = std::move(out);
  } else if (op == 20 && r.Remaining() >= 22) { // SM_TELEPORT_LOC
    uint8_t portAnim = r.ReadU8();
    uint32_t mapId = r.ReadU32();
    uint32_t instId = r.ReadU32();
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint8_t heading = r.ReadU8();
    g_selectedWorldId = mapId;
    char msg[192];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_TELEPORT_LOC\",\"portAnimation\":%u,\"worldId\":%u,\"instanceId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"heading\":%u}",
      portAnim, mapId, instId, x, y, z, heading
    );
    g_lastEventJson = msg;
  } else if (op == 203 && r.Remaining() >= 17) { // SM_POSITION
    uint32_t objId = r.ReadU32();
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint8_t heading = r.ReadU8();
    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      it->second.x = x; it->second.y = y; it->second.z = z;
      it->second.destX = x; it->second.destY = y; it->second.destZ = z;
      it->second.vx = 0.0f; it->second.vy = 0.0f; it->second.vz = 0.0f;
      it->second.heading = heading;
      it->second.moveTypeMask = 0;
      it->second.stateFlags = 0;
      it->second.timestampMs = GetNetTimeMs();
      SyncWorldSnapshotForEntity(it->second, false);
    }
    char msg[160];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_POSITION\",\"objectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"heading\":%u}", objId, x, y, z, heading);
    g_lastEventJson = msg;
  } else if (op == 194 && r.Remaining() >= 21) { // SM_FORCED_MOVE
    uint32_t casterId = r.ReadU32();
    uint32_t targetId = r.ReadU32();
    r.Skip(1);
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    auto it = g_worldEntities.find(targetId);
    if (it != g_worldEntities.end()) {
      it->second.x = x; it->second.y = y; it->second.z = z;
      it->second.destX = x; it->second.destY = y; it->second.destZ = z;
      it->second.vx = 0.0f; it->second.vy = 0.0f; it->second.vz = 0.0f;
      it->second.moveTypeMask = 0;
      it->second.stateFlags = 0;
      it->second.timestampMs = GetNetTimeMs();
      SyncWorldSnapshotForEntity(it->second, false);
    }
    char msg[160];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_FORCED_MOVE\",\"casterId\":%u,\"objectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f}", casterId, targetId, x, y, z);
    g_lastEventJson = msg;
  } else if (op == 41 && r.Remaining() >= 14) { // SM_TARGET_SELECTED
    uint32_t targetId = r.ReadU32();
    uint16_t level = r.ReadU16();
    uint32_t maxHp = r.ReadU32();
    uint32_t hp = r.ReadU32();
    char msg[128];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_TARGET_SELECTED\",\"objectId\":%u,\"level\":%u,\"maxHp\":%u,\"hp\":%u}", targetId, level, maxHp, hp);
    g_lastEventJson = msg;
  } else if (op == 80 && r.Remaining() >= 8) { // SM_TARGET_UPDATE
    uint32_t playerId = r.ReadU32();
    uint32_t targetId = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_TARGET_UPDATE\",\"playerObjectId\":%u,\"targetObjectId\":%u}", playerId, targetId);
    g_lastEventJson = msg;
  } else if (op == 25 && r.Remaining() >= 11) { // SM_SYSTEM_MESSAGE
    uint8_t chatType = r.ReadU8();
    r.Skip(1);
    uint32_t senderObj = r.ReadU32();
    uint32_t msgId = r.ReadU32();
    uint8_t paramCount = r.ReadU8();
    std::string out = "{\"type\":\"SM_SYSTEM_MESSAGE\",\"chatType\":" + std::to_string(chatType) +
      ",\"senderObjectId\":" + std::to_string(senderObj) +
      ",\"msgId\":" + std::to_string(msgId) + ",\"params\":[";
    for (uint8_t pi = 0; pi < paramCount && r.Remaining() > 0; ++pi) {
      if (pi) out.push_back(',');
      if (r.Remaining() >= 8 && r.PeekU16() == 0x24u) {
        r.Skip(2);
        uint32_t descId = r.ReadU32();
        r.Skip(2);
        out += "{\"descId\":" + std::to_string(descId) + "}";
      } else {
        std::string pStr = r.ReadWStr();
        AppendJsonStr(out, pStr);
      }
    }
    out += "]}";
    g_lastEventJson = std::move(out);
  } else if (op == 55 && r.Remaining() >= 18) { // SM_MOVE (Classic 5.0 full MovementMask + dead-reckoning)
    uint32_t objId = r.ReadU32();
    float x = r.ReadF32(), y = r.ReadF32(), z = r.ReadF32();
    uint8_t heading = r.ReadU8();
    uint8_t mask = r.ReadU8();
    float destX = x, destY = y, destZ = z;
    float vx = 0.0f, vy = 0.0f, vz = 0.0f;
    uint8_t glideFlag = 0;
    uint8_t stateFlags = (mask != 0) ? 0x01u : 0x00u;

    if ((mask & 0xC0u) == 0xC0u && r.Remaining() >= 12) {
      float f0 = r.ReadF32(), f1 = r.ReadF32(), f2 = r.ReadF32();
      if ((mask & 0x20u) == 0) {
        vx = f0; vy = f1; vz = f2;
        destX = x + f0; destY = y + f1; destZ = z + f2;
        stateFlags |= 0x08u;
      } else {
        destX = f0; destY = f1; destZ = f2;
        float dx = destX - x, dy = destY - y, dz = destZ - z;
        float dist = std::sqrt(dx * dx + dy * dy + dz * dz);
        if (dist > 0.001f) {
          constexpr float kDefaultMoveSpeed = 6.0f;
          vx = (dx / dist) * kDefaultMoveSpeed;
          vy = (dy / dist) * kDefaultMoveSpeed;
          vz = (dz / dist) * kDefaultMoveSpeed;
        }
        stateFlags |= 0x04u;
      }
    }
    if ((mask & 0x04u) != 0 && r.Remaining() >= 1) { // GLIDE
      glideFlag = r.ReadU8();
      if (glideFlag == 4 && r.Remaining() >= 1) r.Skip(1); // GEYSER locationId
      stateFlags |= 0x02u;
    }
    if ((mask & 0x08u) != 0) stateFlags |= 0x20u; // FALL
    if ((mask & 0x10u) != 0 && r.Remaining() >= 20) { // VEHICLE
      r.Skip(8);
      vx = r.ReadF32(); vy = r.ReadF32(); vz = r.ReadF32();
      stateFlags |= 0x10u;
    }
    if ((mask & 0xC4u) == 0xC4u && r.Remaining() >= 13) { // STARTMOVE_NEW trailing vector
      float nx = r.ReadF32(), ny = r.ReadF32(), nz = r.ReadF32();
      r.Skip(1);
      if ((mask & 0x20u) != 0) {
        destX = nx; destY = ny; destZ = nz;
        stateFlags |= 0x04u;
      } else {
        vx = nx; vy = ny; vz = nz;
        destX = x + nx; destY = y + ny; destZ = z + nz;
        stateFlags |= 0x08u;
      }
    }

    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      auto& ent = it->second;
      ent.x = x;
      ent.y = y;
      ent.z = z;
      ent.destX = destX;
      ent.destY = destY;
      ent.destZ = destZ;
      ent.vx = vx;
      ent.vy = vy;
      ent.vz = vz;
      ent.heading = heading;
      ent.moveTypeMask = mask;
      ent.glideFlag = glideFlag;
      ent.stateFlags = stateFlags;
      ent.timestampMs = GetNetTimeMs();
      SyncWorldSnapshotForEntity(ent, false);
    }
    char msg[320];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_MOVE\",\"objectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"destX\":%.3f,\"destY\":%.3f,\"destZ\":%.3f,\"vx\":%.3f,\"vy\":%.3f,\"vz\":%.3f,\"heading\":%u,\"mask\":%u,\"glideFlag\":%u,\"isMoving\":%s}",
      objId, x, y, z, destX, destY, destZ, vx, vy, vz, heading, mask, glideFlag, (mask != 0) ? "true" : "false"
    );
    g_lastEventJson = msg;
  } else if (op == 22) { // SM_DELETE
    uint32_t objId = r.ReadU32();
    RemoveWorldSnapshotByObjId(objId);
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_DELETE\",\"objectId\":%u}", objId);
    g_lastEventJson = msg;
  } else if (op == 39 && r.Remaining() >= 12) { // SM_TIME_CHECK (0x0027 / wire 0x003F)
    uint32_t serverUpTime = r.ReadU32();
    uint32_t nanoTime = r.ReadU32();
    uint32_t unixTime = r.ReadU32();
    uint32_t flag = (r.Remaining() >= 4) ? r.ReadU32() : 2u;
    char msg[192];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_TIME_CHECK\",\"serverUpTime\":%u,\"nanoTime\":%u,\"time\":%u,\"flag\":%u}",
      serverUpTime, nanoTime, unixTime, flag
    );
    g_lastEventJson = msg;
  } else if (op == 141) { // SM_PONG (0x008D / wire 0x0185)
    g_lastEventJson = "{\"type\":\"SM_PONG\"}";
  } else if (op == 38 && r.Remaining() >= 4) { // SM_GAME_TIME (0x0026 / wire 0x003E)
    uint32_t gameTime = r.ReadU32();
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_GAME_TIME\",\"gameTime\":%u}", gameTime);
    g_lastEventJson = msg;
  } else if (op == 30 && r.Remaining() >= 3) { // SM_UI_SETTINGS (0x001E / wire 0x0036)
    uint8_t settingsType = r.ReadU8();
    uint16_t allocSize = r.ReadU16();
    size_t payloadBytes = r.Remaining();
    std::string b64 = (payloadBytes > 0) ? EncodeBase64Bytes(r.ptr + r.pos, payloadBytes) : "";
    std::string out = "{\"type\":\"SM_UI_SETTINGS\",\"settingsType\":" + std::to_string(settingsType) +
      ",\"allocSize\":" + std::to_string(allocSize) +
      ",\"byteLength\":" + std::to_string(payloadBytes) +
      ",\"dataB64\":";
    AppendJsonStr(out, b64);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 183 && r.Remaining() >= 9) { // SM_CUSTOM_SETTINGS (0x00B7 / wire 0x01AF)
    uint32_t objId = r.ReadU32();
    uint8_t unk = r.ReadU8();
    uint16_t display = r.ReadU16();
    uint16_t deny = r.ReadU16();
    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      it->second.customDisplay = display;
      it->second.customDeny = deny;
      ++g_worldSpawnSeq;
    }
    char msg[160];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_CUSTOM_SETTINGS\",\"objectId\":%u,\"unk\":%u,\"display\":%u,\"deny\":%u}",
      objId, unk, display, deny
    );
    g_lastEventJson = msg;
  } else if (op == 24) { // SM_MESSAGE
    uint8_t chatType = r.ReadU8();
    r.Skip(1); // senderRace
    uint32_t senderObj = r.ReadU32();
    std::string senderName = r.ReadWStr();
    std::string message = r.ReadWStr();
    std::string out = "{\"type\":\"SM_MESSAGE\",\"chatType\":" + std::to_string(chatType) +
      ",\"senderObjectId\":" + std::to_string(senderObj) + ",\"senderName\":";
    AppendJsonStr(out, senderName);
    out += ",\"message\":";
    AppendJsonStr(out, message);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 0x11B && r.Remaining() >= 10) { // S_QUNA_BALANCE (quna_fix.h parity, no STS 6600)
    const uint16_t code = r.ReadU16();
    const uint64_t balance = r.ReadU64();
    const std::string balStr = std::to_string(balance);
    std::string out = "{\"type\":\"SM_QUNA_BALANCE\",\"code\":" + std::to_string(code) +
      ",\"balance\":\"";
    out += balStr;
    out += "\",\"paidQuna\":\"";
    out += balStr;
    out += "\",\"freeQuna\":\"0\"}";
    g_lastEventJson = std::move(out);
  } else if (op == 54 && r.Remaining() >= 19) { // SM_ATTACK (0x0036 / wire 0x002E)
    const uint32_t attackerId = r.ReadU32();
    const uint8_t attackNo = r.ReadU8();
    const uint16_t timeVal = r.ReadU16();
    const uint8_t atkAnim = r.ReadU8();
    const uint8_t handAnim = r.ReadU8();
    const uint32_t targetId = r.ReadU32();
    const uint8_t targetHpPct = r.ReadU8();
    const uint8_t attackerHpPct = r.ReadU8();
    const uint16_t counterFlags = r.ReadU16();
    const uint16_t reservedH = r.ReadU16();
    (void)reservedH;
    float critX = 0.0f, critY = 0.0f, critZ = 0.0f;
    bool hasCritPos = false;
    if ((counterFlags == 1u || counterFlags == 2u || counterFlags == 1025u || counterFlags == 1026u) && r.Remaining() >= 13) {
      critX = r.ReadF32();
      critY = r.ReadF32();
      critZ = r.ReadF32();
      hasCritPos = true;
    }
    const uint8_t atkCount = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    std::string resultsJson = "[";
    for (uint8_t i = 0; i < atkCount && r.Remaining() >= 6; ++i) {
      const int32_t dmg = static_cast<int32_t>(r.ReadU32());
      const int8_t atkStatus = static_cast<int8_t>(r.ReadU8());
      const uint8_t shieldType = r.ReadU8();
      uint32_t protectorId = 0, protectedDmg = 0, reflectedDmg = 0, mpAbsorbed = 0;
      if ((shieldType == 8u || shieldType == 10u) && r.Remaining() >= 12) {
        protectorId = r.ReadU32();
        protectedDmg = r.ReadU32();
        r.Skip(4);
      } else if (shieldType == 16u && r.Remaining() >= 28) {
        r.Skip(20);
        mpAbsorbed = r.ReadU32();
        r.Skip(4);
      } else if (shieldType != 0u && shieldType != 2u && r.Remaining() >= 28) {
        protectorId = r.ReadU32();
        protectedDmg = r.ReadU32();
        r.Skip(4);
        reflectedDmg = r.ReadU32();
        r.Skip(12);
      }
      if (i > 0) resultsJson.push_back(',');
      char rb[192];
      std::snprintf(
        rb, sizeof(rb),
        "{\"damage\":%d,\"attackStatus\":%d,\"shieldType\":%u,\"protectorId\":%u,\"protectedDamage\":%u,\"reflectedDamage\":%u,\"mpAbsorbed\":%u}",
        dmg, static_cast<int>(atkStatus), shieldType, protectorId, protectedDmg, reflectedDmg, mpAbsorbed
      );
      resultsJson += rb;
    }
    resultsJson.push_back(']');

    auto updateHp = [](uint32_t id, uint8_t hp) {
      auto it = g_worldEntities.find(id);
      if (it != g_worldEntities.end()) {
        it->second.hpPct = hp;
        SyncWorldSnapshotForEntity(it->second, false);
      }
    };
    updateHp(targetId, targetHpPct);
    updateHp(attackerId, attackerHpPct);

    char msg[256];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_ATTACK\",\"attackerId\":%u,\"attackNo\":%u,\"time\":%u,\"atkAnim\":%u,\"handAnim\":%u,\"targetId\":%u,\"targetHpPct\":%u,\"attackerHpPct\":%u,\"counterFlags\":%u,\"hasCritPos\":%s,\"critX\":%.3f,\"critY\":%.3f,\"critZ\":%.3f,\"results\":",
      attackerId, attackNo, timeVal, atkAnim, handAnim, targetId, targetHpPct, attackerHpPct, counterFlags,
      hasCritPos ? "true" : "false", critX, critY, critZ
    );
    g_lastEventJson = std::string(msg) + resultsJson + "}";
  } else if (op == 5 && r.Remaining() >= 14) { // SM_ATTACK_STATUS (0x0005 / wire 0x001D)
    const uint32_t objId = r.ReadU32();
    const int32_t value = static_cast<int32_t>(r.ReadU32());
    const uint8_t statusType = r.ReadU8();
    const uint8_t hpPct = r.ReadU8();
    const uint16_t skillId = r.ReadU16();
    const uint16_t unk1 = r.ReadU16();
    (void)unk1;
    const uint16_t logId = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    const uint32_t attackerId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    auto it = g_worldEntities.find(objId);
    if (it != g_worldEntities.end()) {
      it->second.hpPct = hpPct;
      SyncWorldSnapshotForEntity(it->second, false);
    }
    char msg[224];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_ATTACK_STATUS\",\"objectId\":%u,\"value\":%d,\"statusType\":%u,\"hpPercent\":%u,\"skillId\":%u,\"logId\":%u,\"attackerId\":%u}",
      objId, value, statusType, hpPct, skillId, logId, attackerId
    );
    g_lastEventJson = msg;
  } else if (op == 33 && r.Remaining() >= 12) { // SM_CASTSPELL (0x0021 / wire 0x0031)
    const uint32_t effectorId = r.ReadU32();
    const uint16_t spellId = r.ReadU16();
    const uint8_t level = r.ReadU8();
    const uint8_t targetType = r.ReadU8();
    uint32_t targetObjId = 0;
    float tx = 0.0f, ty = 0.0f, tz = 0.0f;
    if (targetType == 1 && r.Remaining() >= 12) {
      tx = r.ReadF32(); ty = r.ReadF32(); tz = r.ReadF32();
    } else if (targetType == 2 && r.Remaining() >= 44) {
      tx = r.ReadF32(); ty = r.ReadF32(); tz = r.ReadF32();
      r.Skip(32);
    } else if (r.Remaining() >= 4) {
      targetObjId = r.ReadU32();
    }
    const uint16_t castDuration = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    if (r.Remaining() >= 1) r.Skip(1);
    const float castSpeed = r.Remaining() >= 4 ? r.ReadF32() : 1.0f;
    const uint8_t allowBoost = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    char msg[256];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_CASTSPELL\",\"effectorId\":%u,\"spellId\":%u,\"level\":%u,\"targetType\":%u,\"targetObjectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"castDurationMs\":%u,\"castSpeed\":%.3f,\"allowBoost\":%s}",
      effectorId, spellId, level, targetType, targetObjId, tx, ty, tz, castDuration, castSpeed, allowBoost ? "true" : "false"
    );
    g_lastEventJson = msg;
  } else if (op == 43 && r.Remaining() >= 18) { // SM_CASTSPELL_RESULT (0x002B / wire 0x003B)
    const uint32_t effectorId = r.ReadU32();
    const uint8_t targetType = r.ReadU8();
    uint32_t targetObjId = 0;
    float tx = 0.0f, ty = 0.0f, tz = 0.0f;
    if (targetType == 1 && r.Remaining() >= 12) {
      tx = r.ReadF32(); ty = r.ReadF32(); tz = r.ReadF32();
    } else if (targetType == 2 && r.Remaining() >= 44) {
      tx = r.ReadF32(); ty = r.ReadF32(); tz = r.ReadF32();
      r.Skip(32);
    } else if (r.Remaining() >= 4) {
      targetObjId = r.ReadU32();
    }
    const uint16_t spellId = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    const uint8_t level = r.Remaining() >= 1 ? r.ReadU8() : 1u;
    const uint32_t cooldown = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint16_t hitTime = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    if (r.Remaining() >= 1) r.Skip(1);
    const uint8_t flags = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    const uint8_t subKind = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    uint8_t dashStatus = 0;
    if (subKind == 2u) {
      if (r.Remaining() >= 9) r.Skip(9);
    } else {
      dashStatus = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      if ((dashStatus >= 1u && dashStatus <= 4u) || dashStatus == 6u || dashStatus == 8u) {
        if (r.Remaining() >= 13) r.Skip(13);
      }
    }
    const uint32_t motionVariant = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint16_t effCount = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    std::string effJson = "[";
    for (uint16_t i = 0; i < effCount && r.Remaining() >= 11; ++i) {
      const uint32_t effectedId = r.ReadU32();
      const uint8_t effectResult = r.ReadU8();
      const uint8_t effectedHpPct = r.ReadU8();
      const uint8_t effectorHpPct = r.ReadU8();
      const uint8_t spellStatus = r.ReadU8();
      const uint8_t successMask = r.ReadU8();
      if (r.Remaining() >= 2) r.Skip(2);
      const uint8_t carvedSignet = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      if (spellStatus == 1u || spellStatus == 2u || spellStatus == 4u || spellStatus == 8u) {
        if (r.Remaining() >= 12) r.Skip(12);
      } else if (spellStatus == 16u) {
        if (r.Remaining() >= 1) r.Skip(1);
      }
      const uint8_t resCount = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      std::string resJson = "[";
      for (uint8_t ri = 0; ri < resCount && r.Remaining() >= 5; ++ri) {
        const uint8_t rType = r.ReadU8();
        const int32_t rVal = static_cast<int32_t>(r.ReadU32());
        const int8_t rAtkSt = r.Remaining() >= 1 ? static_cast<int8_t>(r.ReadU8()) : 10;
        const uint8_t rShield = r.Remaining() >= 1 ? r.ReadU8() : 0u;
        if ((rShield == 8u || rShield == 10u) && r.Remaining() >= 12) r.Skip(12);
        else if (rShield != 0u && rShield != 2u && r.Remaining() >= 28) r.Skip(28);
        if (ri > 0) resJson.push_back(',');
        char rbuf[96];
        std::snprintf(rbuf, sizeof(rbuf), "{\"type\":%u,\"value\":%d,\"attackStatus\":%d}", rType, rVal, static_cast<int>(rAtkSt));
        resJson += rbuf;
      }
      resJson.push_back(']');

      auto itEd = g_worldEntities.find(effectedId);
      if (itEd != g_worldEntities.end()) {
        itEd->second.hpPct = effectedHpPct;
        SyncWorldSnapshotForEntity(itEd->second, false);
      }
      auto itEr = g_worldEntities.find(effectorId);
      if (itEr != g_worldEntities.end()) {
        itEr->second.hpPct = effectorHpPct;
        SyncWorldSnapshotForEntity(itEr->second, false);
      }

      if (i > 0) effJson.push_back(',');
      char eb[192];
      std::snprintf(
        eb, sizeof(eb),
        "{\"effectedId\":%u,\"effectResult\":%u,\"hpPct\":%u,\"effectorHpPct\":%u,\"spellStatus\":%u,\"successMask\":%u,\"signets\":%u,\"reserved\":",
        effectedId, effectResult, effectedHpPct, effectorHpPct, spellStatus, successMask, carvedSignet
      );
      effJson += eb;
      effJson += resJson;
      effJson.push_back('}');
    }
    effJson.push_back(']');

    char hdr[256];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_CASTSPELL_RESULT\",\"effectorId\":%u,\"targetType\":%u,\"targetObjectId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"spellId\":%u,\"level\":%u,\"cooldownMs\":%u,\"hitTimeMs\":%u,\"flags\":%u,\"dashStatus\":%u,\"motionVariant\":%u,\"effects\":",
      effectorId, targetType, targetObjId, tx, ty, tz, spellId, level, cooldown, hitTime, flags, dashStatus, motionVariant
    );
    g_lastEventJson = std::string(hdr) + effJson + "}";
  } else if (op == 44 && r.Remaining() >= 2) { // SM_SKILL_LIST (0x002C / wire 0x0024)
    const uint16_t count = r.ReadU16();
    std::string skillsJson = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 11; ++i) {
      const uint16_t skillId = r.ReadU16();
      const uint16_t skillLevel = r.ReadU16();
      r.Skip(1);
      const uint8_t barSize = r.ReadU8();
      const uint32_t flag = r.ReadU32();
      const uint8_t skillType = r.ReadU8();
      if (i > 0) skillsJson.push_back(',');
      char sb[128];
      std::snprintf(
        sb, sizeof(sb),
        "{\"skillId\":%u,\"level\":%u,\"barSize\":%u,\"flag\":%u,\"skillType\":%u}",
        skillId, skillLevel, barSize, flag, skillType
      );
      skillsJson += sb;
    }
    skillsJson.push_back(']');
    const uint32_t messageId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    g_lastEventJson = "{\"type\":\"SM_SKILL_LIST\",\"messageId\":" + std::to_string(messageId) + ",\"skills\":" + skillsJson + "}";
  } else if (op == 45 && r.Remaining() >= 2) { // SM_SKILL_REMOVE (0x002D / wire 0x0025)
    const uint16_t skillId = r.ReadU16();
    g_lastEventJson = "{\"type\":\"SM_SKILL_REMOVE\",\"skillId\":" + std::to_string(skillId) + "}";
  } else if (op == 46 && r.Remaining() >= 3) { // SM_SKILL_ACTIVATION (0x002E / wire 0x0026)
    const uint16_t skillId = r.ReadU16();
    const uint8_t isActive = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_SKILL_ACTIVATION\",\"skillId\":" + std::to_string(skillId) + ",\"active\":" + std::string(isActive ? "true" : "false") + "}";
  } else if (op == 51 && r.Remaining() >= 3) { // SM_SKILL_COOLDOWN (0x0033 / wire 0x0023)
    const uint16_t count = r.ReadU16();
    const uint8_t notify = r.ReadU8();
    std::string cdJson = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 6; ++i) {
      const uint16_t skillId = r.ReadU16();
      const uint32_t remSec = r.ReadU32();
      if (i > 0) cdJson.push_back(',');
      cdJson += "{\"skillId\":" + std::to_string(skillId) + ",\"remainingSec\":" + std::to_string(remSec) + "}";
    }
    cdJson.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_SKILL_COOLDOWN\",\"notify\":" + std::string(notify ? "true" : "false") + ",\"cooldowns\":" + cdJson + "}";
  } else if (op == 42 && r.Remaining() >= 6) { // SM_SKILL_CANCEL (0x002A / wire 0x003A)
    const uint32_t objId = r.ReadU32();
    const uint16_t skillId = r.ReadU16();
    g_lastEventJson = "{\"type\":\"SM_SKILL_CANCEL\",\"objectId\":" + std::to_string(objId) + ",\"skillId\":" + std::to_string(skillId) + "}";
  } else if ((op == 49 && r.Remaining() >= 15) || (op == 50 && r.Remaining() >= 20)) { // SM_ABNORMAL_STATE (49) / SM_ABNORMAL_EFFECT (50)
    const bool isOther = (op == 50);
    const uint32_t objectId = isOther ? r.ReadU32() : g_accountId;
    const uint8_t effectType = isOther ? r.ReadU8() : 0u;
    if (isOther) r.Skip(4);
    const uint32_t abnormals = r.ReadU32();
    r.Skip(isOther ? 4 : 8);
    const uint8_t slot = r.ReadU8();
    const uint16_t count = r.ReadU16();
    std::string effs = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 23; ++i) {
      const uint32_t effectorId = r.ReadU32();
      const uint32_t tplId = r.ReadU32();
      const uint16_t skillId = r.ReadU16();
      const uint8_t skillLvl = r.ReadU8();
      const uint8_t targetSlot = r.ReadU8();
      const uint32_t remMs = r.ReadU32();
      const uint32_t signet = r.ReadU32();
      r.Skip(2);
      const uint8_t changed = r.ReadU8();
      if (i > 0) effs.push_back(',');
      char eb[192];
      std::snprintf(
        eb, sizeof(eb),
        "{\"effectorId\":%u,\"templateId\":%u,\"skillId\":%u,\"level\":%u,\"slot\":%u,\"remainingMs\":%u,\"signets\":%u,\"changed\":%s}",
        effectorId, tplId, skillId, skillLvl, targetSlot, remMs, signet, changed ? "true" : "false"
      );
      effs += eb;
    }
    effs.push_back(']');
    g_lastEventJson = std::string(isOther ? "{\"type\":\"SM_ABNORMAL_EFFECT\",\"objectId\":" : "{\"type\":\"SM_ABNORMAL_STATE\",\"objectId\":") +
      std::to_string(objectId) + ",\"effectType\":" + std::to_string(effectType) +
      ",\"abnormals\":" + std::to_string(abnormals) + ",\"slot\":" + std::to_string(slot) + ",\"effects\":" + effs + "}";
  } else if (op == 37 && r.Remaining() >= 11) { // SM_EMOTION (0x0025 / wire 0x003D)
    const uint32_t senderObj = r.ReadU32();
    const uint8_t et = r.ReadU8();
    const uint16_t state = r.ReadU16();
    const float speed = r.ReadF32();
    uint32_t targetObjId = 0, emotion = 0;
    uint16_t baseAtkSpd = 0, curAtkSpd = 0;
    if (et == 55u && r.Remaining() >= 4) {
      r.Skip(2);
      emotion = r.ReadU16();
    } else if ((et == 18u || (et >= 40u && et <= 43u)) && r.Remaining() >= 4) {
      targetObjId = r.ReadU32();
    } else if ((et == 4u || et == 5u) && r.Remaining() >= 13) {
      r.Skip(13);
    } else if (et == 6u && r.Remaining() >= 4) {
      emotion = r.ReadU32();
    } else if (et == 8u && r.Remaining() >= 8) {
      emotion = r.ReadU32();
      targetObjId = r.ReadU32();
    } else if (et == 21u && r.Remaining() >= 7) {
      targetObjId = r.ReadU32();
      emotion = r.ReadU16();
      r.Skip(1);
    } else if (et == 35u && r.Remaining() >= 4) {
      baseAtkSpd = r.ReadU16();
      curAtkSpd = r.ReadU16();
    } else if (et != 0u && et != 1u && et != 2u && et != 3u && et != 7u && et != 13u && et != 14u &&
               et != 24u && et != 25u && et != 26u && et != 27u && et != 38u && et != 39u &&
               et != 46u && et != 47u && et != 48u && r.Remaining() >= 4) {
      targetObjId = r.ReadU32();
    }
    auto itEnt = g_worldEntities.find(senderObj);
    if (itEnt != g_worldEntities.end()) {
      if (et == 13u || et == 46u) {
        itEnt->second.stateFlags |= 0x02u;
        SyncWorldSnapshotForEntity(itEnt->second, false);
      } else if (et == 14u || et == 47u || et == 48u) {
        itEnt->second.stateFlags &= ~0x02u;
        SyncWorldSnapshotForEntity(itEnt->second, false);
      }
    }
    char msg[224];
    std::snprintf(
      msg, sizeof(msg),
      "{\"type\":\"SM_EMOTION\",\"senderObjectId\":%u,\"emotionType\":%u,\"state\":%u,\"speed\":%.3f,\"targetObjectId\":%u,\"emotion\":%u,\"baseAttackSpeed\":%u,\"currentAttackSpeed\":%u}",
      senderObj, et, state, speed, targetObjId, emotion, baseAtkSpd, curAtkSpd
    );
    g_lastEventJson = msg;
  } else if (op == 40 && r.Remaining() >= 9) { // SM_LOOKATOBJECT (0x0028 / wire 0x0038)
    const uint32_t objId = r.ReadU32();
    const uint32_t targetId = r.ReadU32();
    const uint8_t heading = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_LOOKATOBJECT\",\"objectId\":" + std::to_string(objId) +
      ",\"targetObjectId\":" + std::to_string(targetId) + ",\"heading\":" + std::to_string(heading) + "}";
  } else if (op == 244 && r.Remaining() >= 8) { // SM_FLY_TIME (0x00F4 / wire 0x016C)
    const uint32_t curFp = r.ReadU32();
    const uint32_t maxFp = r.ReadU32();
    g_lastEventJson = "{\"type\":\"SM_FLY_TIME\",\"currentFp\":" + std::to_string(curFp) + ",\"maxFp\":" + std::to_string(maxFp) + "}";
  } else if (op == 162 && r.Remaining() >= 5) { // SM_WINDSTREAM (0x00A2 / wire 0x01B2)
    const uint32_t unk1 = r.ReadU32();
    const uint8_t unk2 = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_WINDSTREAM\",\"unk1\":" + std::to_string(unk1) + ",\"unk2\":" + std::to_string(unk2) + "}";
  } else if (op == 163 && r.Remaining() >= 13) { // SM_WINDSTREAM_ANNOUNCE (0x00A3 / wire 0x01B3)
    const uint32_t bidir = r.ReadU32();
    const uint32_t mapId = r.ReadU32();
    const uint32_t streamId = r.ReadU32();
    const uint8_t state = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_WINDSTREAM_ANNOUNCE\",\"bidirectional\":" + std::to_string(bidir) +
      ",\"mapId\":" + std::to_string(mapId) + ",\"streamId\":" + std::to_string(streamId) + ",\"state\":" + std::to_string(state) + "}";
  } else if (op == 192 && r.Remaining() >= 8) { // SM_DIE (0x00C0 / wire 0x0150)
    const uint8_t allowSkill = r.ReadU8();
    const uint8_t allowItem = r.ReadU8();
    const uint32_t kiskTime = r.ReadU32();
    const uint8_t allowInstance = r.ReadU8();
    const uint8_t invasion = r.ReadU8();
    g_lastEventJson = std::string("{\"type\":\"SM_DIE\",\"allowReviveBySkill\":") + (allowSkill ? "true" : "false") +
      ",\"allowReviveByItem\":" + (allowItem ? "true" : "false") +
      ",\"remainingKiskSeconds\":" + std::to_string(kiskTime) +
      ",\"allowInstanceRevive\":" + (allowInstance ? "true" : "false") +
      ",\"invasion\":" + (invasion ? "true" : "false") + "}";
  } else if (op == 26 && r.Remaining() >= 9) { // SM_INVENTORY_INFO (0x001A / wire 0x000A)
    const uint8_t isFirst = r.ReadU8();
    const uint8_t npcExp = r.ReadU8();
    const uint8_t questExp = r.ReadU8();
    const uint8_t itemExp = r.ReadU8();
    r.Skip(3);
    const uint16_t count = r.ReadU16();
    std::string itemsJson = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 10; ++i) {
      const uint32_t objId = r.ReadU32();
      const uint32_t tplId = r.ReadU32();
      DecodedItemBlobInfo b;
      ParseItemInfoBlob(r, b);
      const uint16_t tailSlot = r.Remaining() >= 2 ? r.ReadU16() : 0xFFFFu;
      const uint8_t isCloth = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      if (i > 0) itemsJson.push_back(',');
      AppendDecodedItemJson(itemsJson, objId, tplId, b, tailSlot, isCloth);
    }
    itemsJson.push_back(']');
    char hdr[192];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_INVENTORY_INFO\",\"isFirstPacket\":%s,\"npcExpands\":%u,\"questExpands\":%u,\"itemExpands\":%u,\"items\":",
      isFirst ? "true" : "false", npcExp, questExp, itemExp
    );
    g_lastEventJson = std::string(hdr) + itemsJson + "}";
  } else if (op == 27 && r.Remaining() >= 8) { // SM_INVENTORY_ADD_ITEM (0x001B / wire 0x000B)
    const uint32_t addMask = r.ReadU32();
    r.Skip(2);
    const uint16_t count = r.ReadU16();
    std::string itemsJson = "[";
    for (uint16_t i = 0; i < count && r.Remaining() >= 10; ++i) {
      const uint32_t objId = r.ReadU32();
      const uint32_t tplId = r.ReadU32();
      DecodedItemBlobInfo b;
      ParseItemInfoBlob(r, b);
      const uint16_t tailSlot = r.Remaining() >= 2 ? r.ReadU16() : 0xFFFFu;
      const uint8_t isCloth = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      if (i > 0) itemsJson.push_back(',');
      AppendDecodedItemJson(itemsJson, objId, tplId, b, tailSlot, isCloth);
    }
    itemsJson.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_INVENTORY_ADD_ITEM\",\"addMask\":" + std::to_string(addMask) + ",\"items\":" + itemsJson + "}";
  } else if (op == 28 && r.Remaining() >= 8) { // SM_DELETE_ITEM (0x001C / wire 0x0034)
    const uint32_t objId = r.ReadU32();
    const uint32_t delMask = r.ReadU32();
    g_lastEventJson = "{\"type\":\"SM_DELETE_ITEM\",\"objectId\":" + std::to_string(objId) + ",\"deleteMask\":" + std::to_string(delMask) + "}";
  } else if (op == 29 && r.Remaining() >= 6) { // SM_INVENTORY_UPDATE_ITEM (0x001D / wire 0x0035)
    const uint32_t objId = r.ReadU32();
    DecodedItemBlobInfo b;
    ParseItemInfoBlob(r, b);
    const uint32_t reason = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    std::string itemJson;
    AppendDecodedItemJson(itemJson, objId, 0u, b, 0xFFFFu, 0u);
    g_lastEventJson = "{\"type\":\"SM_INVENTORY_UPDATE_ITEM\",\"objectId\":" + std::to_string(objId) +
      ",\"reason\":" + std::to_string(reason) + ",\"item\":" + itemJson + "}";
  } else if (op == 129 && r.Remaining() >= 2) { // SM_CUBE_UPDATE (0x0081 / wire 0x0191)
    const uint8_t action = r.ReadU8();
    const uint8_t actionVal = r.ReadU8();
    uint32_t itemsCnt = 0;
    uint8_t npcExp = 0, questExp = 0, itemExp = 0;
    if (action == 0 && r.Remaining() >= 7) {
      itemsCnt = r.ReadU32();
      npcExp = r.ReadU8();
      questExp = r.ReadU8();
      itemExp = r.ReadU8();
    }
    char buf[224];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_CUBE_UPDATE\",\"action\":%u,\"storageType\":%u,\"itemsCount\":%u,\"npcExpands\":%u,\"questExpands\":%u,\"itemExpands\":%u}",
      action, actionVal, itemsCnt, npcExp, questExp, itemExp
    );
    g_lastEventJson = buf;
  } else if (op == 182 && r.Remaining() >= 28) { // SM_ITEM_USAGE_ANIMATION (0x00B6 / wire 0x01AE)
    const uint32_t pId = r.ReadU32();
    const uint32_t tId = r.ReadU32();
    const uint32_t itemObjId = r.ReadU32();
    const uint32_t itemId = r.ReadU32();
    const uint32_t timeMs = r.ReadU32();
    const uint8_t endFlag = r.ReadU8();
    const uint8_t unk = r.ReadU8();
    const uint8_t unk1 = r.ReadU8();
    const uint8_t unk2 = r.ReadU8();
    const uint32_t unk3 = r.ReadU32();
    (void)unk; (void)unk1; (void)unk2;
    char buf[256];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_ITEM_USAGE_ANIMATION\",\"playerObjectId\":%u,\"targetObjectId\":%u,\"itemObjectId\":%u,\"itemId\":%u,\"timeMs\":%u,\"end\":%u,\"cooldown\":%u}",
      pId, tId, itemObjId, itemId, timeMs, endFlag, unk3
    );
    g_lastEventJson = buf;
  } else if (op == 36 && r.Remaining() >= 12) { // SM_UPDATE_PLAYER_APPEARANCE (0x0024 / wire 0x003C)
    const uint32_t playerId = r.ReadU32();
    r.Skip(4);
    std::vector<EquippedVisualItem> items;
    ReadEquippedItemsBlock(r, items);
    auto itEnt = g_worldEntities.find(playerId);
    if (itEnt != g_worldEntities.end()) {
      itEnt->second.visibleItems = items;
      ++g_worldSpawnSeq;
    }
    std::string out = "{\"type\":\"SM_UPDATE_PLAYER_APPEARANCE\",\"objectId\":" + std::to_string(playerId);
    AppendVisibleItemsJson(out, items);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 60 && r.Remaining() >= 10) { // SM_DIALOG_WINDOW (0x003C / wire 0x01D4)
    const uint32_t targetObj = r.ReadU32();
    const uint16_t pageId = r.ReadU16();
    const uint32_t questId = r.ReadU32();
    if (r.Remaining() >= 2) r.Skip(2);
    const uint16_t extra = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    char buf[192];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_DIALOG_WINDOW\",\"targetObjectId\":%u,\"dialogPageId\":%u,\"questId\":%u,\"extra\":%u}",
      targetObj, pageId, questId, extra
    );
    g_lastEventJson = buf;
  } else if (op == 70 && r.Remaining() >= 4) { // SM_QUEST_LIST (0x0046 / wire 0x01DE)
    r.Skip(2);
    const uint16_t cnt = DecodeNegCount16(r.ReadU16());
    std::string qs = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 18; ++i) {
      const uint32_t qId = r.ReadU32();
      const uint8_t st = r.ReadU8();
      const uint32_t varsFlags = r.ReadU32();
      r.Skip(9);
      if (i > 0) qs.push_back(',');
      char eb[144];
      std::snprintf(
        eb, sizeof(eb),
        "{\"questId\":%u,\"status\":%u,\"vars\":%u,\"flags\":%u}",
        qId, st, varsFlags & 0x00FFFFFFu, (varsFlags >> 24) & 0xFFu
      );
      qs += eb;
    }
    qs.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_QUEST_LIST\",\"quests\":" + qs + "}";
  } else if (op == 122 && r.Remaining() >= 4) { // SM_QUEST_COMPLETED_LIST (0x007A / wire 0x01EA)
    r.Skip(1);
    const uint8_t mode = r.ReadU8();
    const uint16_t cnt = DecodeNegCount16(r.ReadU16());
    std::string qs = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 20; ++i) {
      const uint32_t qId = r.ReadU32();
      const uint32_t compCount = r.ReadU32();
      r.Skip(12);
      if (i > 0) qs.push_back(',');
      qs += "{\"questId\":" + std::to_string(qId) + ",\"completeCount\":" + std::to_string(compCount) + "}";
    }
    qs.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_QUEST_COMPLETED_LIST\",\"updateMode\":" + std::to_string(mode) + ",\"quests\":" + qs + "}";
  } else if (op == 123 && r.Remaining() >= 5) { // SM_QUEST_ACTION (0x007B / wire 0x01EB)
    const uint8_t actType = r.ReadU8();
    const uint32_t qId = r.ReadU32();
    uint8_t status = 0;
    uint32_t vars = 0, flags = 0, timerSec = 0, sharerId = 0;
    uint8_t timerOn = 0, alliance = 0;
    if ((actType == 1u || actType == 2u) && r.Remaining() >= 8) {
      status = r.ReadU8();
      r.Skip(1);
      const uint32_t vf = r.ReadU32();
      vars = vf & 0x00FFFFFFu;
      flags = (vf >> 24) & 0xFFu;
    } else if (actType == 4u && r.Remaining() >= 5) {
      timerSec = r.ReadU32();
      timerOn = r.ReadU8();
    } else if (actType == 5u && r.Remaining() >= 8) {
      sharerId = r.ReadU32();
      alliance = r.ReadU8() != 0;
    }
    char buf[256];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_QUEST_ACTION\",\"actionType\":%u,\"questId\":%u,\"status\":%u,\"vars\":%u,\"flags\":%u,\"timerSec\":%u,\"timerActive\":%s,\"sharerId\":%u,\"shareAlliance\":%s}",
      actType, qId, status, vars, flags, timerSec, timerOn ? "true" : "false", sharerId, alliance ? "true" : "false"
    );
    g_lastEventJson = buf;
  } else if (op == 126 && r.Remaining() >= 3) { // SM_NEARBY_QUESTS (0x007E / wire 0x0196)
    r.Skip(1);
    const uint16_t cnt = DecodeNegCount16(r.ReadU16());
    std::string list = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 4; ++i) {
      const uint32_t raw = r.ReadU32();
      const bool lockedSoon = (raw & (1u << 17)) != 0u;
      const uint32_t qId = raw & 0x1FFFFu;
      if (i > 0) list.push_back(',');
      list += "{\"questId\":" + std::to_string(qId) + ",\"upcoming\":" + std::string(lockedSoon ? "true" : "false") + "}";
    }
    list.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_NEARBY_QUESTS\",\"quests\":" + list + "}";
  } else if (op == 204 && r.Remaining() >= 5) { // SM_LOOT_STATUS (0x00CC / wire 0x0144)
    const uint32_t objId = r.ReadU32();
    const uint8_t st = r.ReadU8();
    g_lastEventJson = "{\"type\":\"SM_LOOT_STATUS\",\"targetObjectId\":" + std::to_string(objId) + ",\"status\":" + std::to_string(st) + "}";
  } else if (op == 205 && r.Remaining() >= 6) { // SM_LOOT_ITEMLIST (0x00CD / wire 0x0145)
    const uint32_t objId = r.ReadU32();
    const uint16_t cnt = r.ReadU16();
    std::string items = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 14; ++i) {
      const uint32_t idx = r.ReadU32();
      const uint32_t itemId = r.ReadU32();
      const uint32_t count = r.ReadU32();
      r.Skip(2);
      if (i > 0) items.push_back(',');
      char ib[128];
      std::snprintf(ib, sizeof(ib), "{\"index\":%u,\"itemId\":%u,\"count\":%u}", idx, itemId, count);
      items += ib;
    }
    items.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_LOOT_ITEMLIST\",\"targetObjectId\":" + std::to_string(objId) + ",\"items\":" + items + "}";
  } else if (op == 35 && r.Remaining() >= 23) { // SM_GATHER_UPDATE (0x0023)
    const uint16_t skillId = r.ReadU16();
    const uint8_t action = r.ReadU8();
    const uint32_t itemId = r.ReadU32();
    const uint32_t success = r.ReadU32();
    const uint32_t failure = r.ReadU32();
    const uint32_t execSpd = r.ReadU32();
    const uint32_t delay = r.ReadU32();
    const uint32_t msgId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    char buf[256];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_GATHER_UPDATE\",\"skillId\":%u,\"action\":%u,\"itemId\":%u,\"success\":%u,\"failure\":%u,\"executionSpeed\":%u,\"delayMs\":%u,\"msgId\":%u}",
      skillId, action, itemId, success, failure, execSpd, delay, msgId
    );
    g_lastEventJson = buf;
  } else if (op == 253 && r.Remaining() >= 15) { // SM_TRADELIST (0x00FD / wire 0x0115)
    const uint32_t targetObj = r.ReadU32();
    const uint8_t npcType = r.ReadU8();
    const uint32_t buyMod = r.ReadU32();
    const uint8_t showBuy = r.ReadU8();
    const uint8_t showSell = r.ReadU8();
    const uint16_t tabCount = r.ReadU16();
    std::string tabs = "[";
    for (uint16_t i = 0; i < tabCount && r.Remaining() >= 4; ++i) {
      if (i > 0) tabs.push_back(',');
      tabs += std::to_string(r.ReadU32());
    }
    tabs.push_back(']');
    const uint16_t limCount = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    std::string lims = "[";
    for (uint16_t i = 0; i < limCount && r.Remaining() >= 16; ++i) {
      const uint32_t itemId = r.ReadU32();
      const uint32_t buyCnt = r.ReadU32();
      const uint32_t sellLim = r.ReadU32();
      const uint32_t tabId = r.ReadU32();
      if (i > 0) lims.push_back(',');
      char lb[144];
      std::snprintf(lb, sizeof(lb), "{\"itemId\":%u,\"buyCount\":%u,\"sellLimit\":%u,\"tabId\":%u}", itemId, buyCnt, sellLim, tabId);
      lims += lb;
    }
    lims.push_back(']');
    char hdr[192];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_TRADELIST\",\"targetObjectId\":%u,\"tradeNpcType\":%u,\"buyPriceModifier\":%u,\"showBuyTab\":%s,\"showSellTab\":%s,\"tabs\":",
      targetObj, npcType, buyMod, showBuy ? "true" : "false", showSell ? "true" : "false"
    );
    g_lastEventJson = std::string(hdr) + tabs + ",\"limitedItems\":" + lims + "}";
  } else if (op == 167 && r.Remaining() >= 7) { // SM_WAREHOUSE_INFO (0x00A7 / wire 0x01BF)
    const uint8_t isFirst = r.ReadU8();
    const uint8_t whType = r.ReadU8();
    r.Skip(1);
    const uint16_t expandLvl = r.ReadU16();
    const uint16_t cnt = r.ReadU16();
    std::string itemsJson = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 10; ++i) {
      const uint32_t objId = r.ReadU32();
      const uint32_t tplId = r.ReadU32();
      DecodedItemBlobInfo b;
      ParseItemInfoBlob(r, b);
      const uint16_t slot = r.Remaining() >= 2 ? r.ReadU16() : 0u;
      if (i > 0) itemsJson.push_back(',');
      AppendDecodedItemJson(itemsJson, objId, tplId, b, slot, 0u);
    }
    itemsJson.push_back(']');
    char hdr[160];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_WAREHOUSE_INFO\",\"isFirstPacket\":%s,\"warehouseType\":%u,\"expandLevel\":%u,\"items\":",
      isFirst ? "true" : "false", whType, expandLvl
    );
    g_lastEventJson = std::string(hdr) + itemsJson + "}";
  } else if (op == 230 && r.Remaining() >= 4) { // SM_CHAT_INIT (0x00E6)
    const uint32_t tokLen = std::min<uint32_t>(256u, r.ReadU32());
    std::vector<uint8_t> tok(tokLen);
    for (uint32_t i = 0; i < tokLen && r.Remaining() >= 1; ++i) tok[i] = r.ReadU8();
    const std::string b64 = EncodeBase64Bytes(tok.data(), tok.size());
    std::string out = "{\"type\":\"SM_CHAT_INIT\",\"tokenLength\":" + std::to_string(tok.size()) + ",\"tokenBase64\":";
    AppendJsonStr(out, b64);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 104 && r.Remaining() >= 14) { // SM_PLAY_MOVIE (0x0068 / wire 0x01F8)
    const uint8_t isMovie = r.ReadU8();
    const uint32_t targetObjId = r.ReadU32();
    const uint32_t questId = r.ReadU32();
    const uint32_t cutsceneId = r.ReadU32();
    (void)r.ReadU8(); // unk
    const uint8_t cannotSkip = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    char buf[224];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_PLAY_MOVIE\",\"isMovie\":%s,\"objectId\":%u,\"questId\":%u,\"cutsceneId\":%u,\"canSkip\":%s}",
      isMovie != 0 ? "true" : "false", targetObjId, questId, cutsceneId, cannotSkip == 0 ? "true" : "false"
    );
    g_lastEventJson = buf;
  } else if (op == 52 && r.Remaining() >= 6) { // SM_QUESTION_WINDOW (0x0034 / wire 0x002C)
    const uint32_t code = r.ReadU32();
    std::string params[3];
    for (int i = 0; i < 3; ++i) params[i] = r.ReadWStr();
    if (r.Remaining() >= 4) r.Skip(4);
    const uint8_t rangeCheck = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    const uint32_t senderId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t rangeOrCd = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    std::string out = "{\"type\":\"SM_QUESTION_WINDOW\",\"code\":" + std::to_string(code) +
      ",\"senderId\":" + std::to_string(senderId) +
      ",\"rangeOrCooldownSec\":" + std::to_string(rangeOrCd) +
      ",\"rangeCheck\":" + std::string(rangeCheck ? "true" : "false") + ",\"params\":[";
    for (int i = 0; i < 3; ++i) {
      if (i > 0) out.push_back(',');
      AppendJsonStr(out, params[i]);
    }
    out += "]}";
    g_lastEventJson = std::move(out);
  } else if (op == 53 && r.Remaining() >= 8) { // SM_CLOSE_QUESTION_WINDOW (0x0035)
    (void)r.ReadU32();
    const uint32_t msgId = r.ReadU32();
    std::string out = "{\"type\":\"SM_CLOSE_QUESTION_WINDOW\",\"msgId\":" + std::to_string(msgId) + ",\"params\":[";
    for (int i = 0; i < 3; ++i) {
      if (i > 0) out.push_back(',');
      AppendJsonStr(out, r.ReadWStr());
    }
    out += "]}";
    g_lastEventJson = std::move(out);
  } else if (op == 89 && r.Remaining() >= 50) { // SM_GROUP_INFO (0x0059)
    const uint32_t groupId = r.ReadU32();
    const uint32_t leaderId = r.ReadU32();
    const uint32_t lootRule = r.ReadU32();
    const uint32_t misc = r.ReadU32();
    const uint32_t common = r.ReadU32();
    const uint32_t superior = r.ReadU32();
    const uint32_t heroic = r.ReadU32();
    const uint32_t fabled = r.ReadU32();
    const uint32_t eternal = r.ReadU32();
    const uint32_t mythic = r.ReadU32();
    const uint32_t divinity = r.ReadU32();
    r.Skip(5); // 0x02(D) + 0x00(C)
    const uint32_t teamType = r.ReadU32();
    const uint32_t subType = r.ReadU32();
    const std::string gName = r.ReadWStr();
    char hdr[320];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"SM_GROUP_INFO\",\"groupId\":%u,\"leaderId\":%u,\"lootRule\":%u,\"misc\":%u,\"teamType\":%u,\"subType\":%u,\"thresholds\":[%u,%u,%u,%u,%u,%u,%u],\"name\":",
      groupId, leaderId, lootRule, misc, teamType, subType, common, superior, heroic, fabled, eternal, mythic, divinity
    );
    std::string out = hdr;
    AppendJsonStr(out, gName);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if ((op == 90 || op == 246) && r.Remaining() >= 67) { // SM_GROUP_MEMBER_INFO (0x5A) / SM_ALLIANCE_MEMBER_INFO (0xF6)
    const uint32_t teamId = r.ReadU32();
    const uint32_t objId = r.ReadU32();
    const uint32_t maxHp = r.ReadU32(), hp = r.ReadU32();
    const uint32_t maxMp = r.ReadU32(), mp = r.ReadU32();
    const uint32_t maxFp = r.ReadU32(), fp = r.ReadU32();
    r.Skip(4);
    const uint32_t mapId = r.ReadU32();
    const uint32_t instId = r.ReadU32();
    const float mx = r.ReadF32(), my = r.ReadF32(), mz = r.ReadF32();
    const uint8_t clsId = r.ReadU8();
    const uint8_t gender = r.ReadU8();
    const uint8_t level = r.ReadU8();
    const uint8_t ev = r.ReadU8();
    r.Skip(1); // unk 0x01
    const uint8_t flyState = r.ReadU8();
    const uint8_t mentorOrZero = r.ReadU8();
    if (r.Remaining() >= 9) r.Skip(9);
    std::string mName;
    if ((ev == 5u || ev == 7u || ev == 13u) && r.Remaining() >= 2) {
      mName = r.ReadWStr();
    }
    char hdr[384];
    std::snprintf(
      hdr, sizeof(hdr),
      "{\"type\":\"%s\",\"groupId\":%u,\"objectId\":%u,\"hp\":%u,\"maxHp\":%u,\"mp\":%u,\"maxMp\":%u,\"fp\":%u,\"maxFp\":%u,\"mapId\":%u,\"instanceId\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"classId\":%u,\"gender\":%u,\"level\":%u,\"eventId\":%u,\"flyState\":%u,\"mentor\":%u,\"name\":",
      op == 90 ? "SM_GROUP_MEMBER_INFO" : "SM_ALLIANCE_MEMBER_INFO",
      teamId, objId, hp, maxHp, mp, maxMp, fp, maxFp, mapId, instId, mx, my, mz, clsId, gender, level, ev, flyState, mentorOrZero
    );
    std::string out = hdr;
    AppendJsonStr(out, mName);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 247) { // SM_LEAVE_GROUP_MEMBER (0xF7)
    g_lastEventJson = "{\"type\":\"SM_LEAVE_GROUP_MEMBER\"}";
  } else if (op == 245 && r.Remaining() >= 70) { // SM_ALLIANCE_INFO (0xF5)
    const uint16_t grpCount = r.ReadU16();
    const uint32_t groupId = r.ReadU32();
    const uint32_t leaderId = r.ReadU32();
    uint32_t vice[4] = {0, 0, 0, 0};
    for (int i = 0; i < 4; ++i) vice[i] = r.ReadU32();
    const uint32_t lootRule = r.ReadU32();
    const uint32_t misc = r.ReadU32();
    r.Skip(28 + 5); // 7 thresholds + 0x02(D) + 0x00(C)
    const uint32_t teamType = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t subType = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    char buf[320];
    std::snprintf(
      buf, sizeof(buf),
      "{\"type\":\"SM_ALLIANCE_INFO\",\"groupCount\":%u,\"allianceId\":%u,\"leaderId\":%u,\"viceCaptains\":[%u,%u,%u,%u],\"lootRule\":%u,\"misc\":%u,\"teamType\":%u,\"subType\":%u}",
      grpCount, groupId, leaderId, vice[0], vice[1], vice[2], vice[3], lootRule, misc, teamType, subType
    );
    g_lastEventJson = buf;
  } else if (op == 109 && r.Remaining() >= 20) { // SM_LEGION_INFO (0x006D)
    const std::string name = r.ReadWStr();
    const uint8_t lvl = r.ReadU8();
    const uint32_t rankPos = r.ReadU32();
    const uint16_t permDep = r.ReadU16();
    const uint16_t permCent = r.ReadU16();
    const uint16_t permLeg = r.ReadU16();
    const uint16_t permVol = r.ReadU16();
    const uint32_t contrib = r.ReadU32();
    r.Skip(12); // 3xD
    std::string anns = "[";
    for (int i = 0; i < 7 && r.Remaining() >= 2; ++i) {
      std::string msg = r.ReadWStr();
      if (msg.empty()) break;
      uint32_t ts = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      if (anns.size() > 1) anns.push_back(',');
      anns += "{\"message\":";
      AppendJsonStr(anns, msg);
      anns += ",\"time\":" + std::to_string(ts) + "}";
    }
    anns.push_back(']');
    const std::string joinIntro = r.Remaining() >= 2 ? r.ReadWStr() : "";
    const uint8_t joinType = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    const uint16_t joinMinLvl = r.Remaining() >= 2 ? r.ReadU16() : 1u;
    const uint32_t campAct = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t legAct = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t growthLvl = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    const uint32_t growthExp = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    if (r.Remaining() >= 4) r.Skip(4);
    const uint32_t essence = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    if (r.Remaining() >= 4) r.Skip(4);
    const uint32_t essencePiece = r.Remaining() >= 4 ? r.ReadU32() : 0u;
    std::string out = "{\"type\":\"SM_LEGION_INFO\",\"name\":";
    AppendJsonStr(out, name);
    char nums[384];
    std::snprintf(
      nums, sizeof(nums),
      ",\"level\":%u,\"rankPos\":%u,\"permissions\":[%u,%u,%u,%u],\"contributionPoints\":%u,\"joinType\":%u,\"joinMinLevel\":%u,\"campaignActivity\":%u,\"legionActivity\":%u,\"growthLevel\":%u,\"growthExp\":%u,\"essence\":%u,\"essencePiece\":%u,\"joinIntro\":",
      lvl, rankPos, permDep, permCent, permLeg, permVol, contrib, joinType, joinMinLvl, campAct, legAct, growthLvl, growthExp, essence, essencePiece
    );
    out += nums;
    AppendJsonStr(out, joinIntro);
    out += ",\"announcements\":" + anns + "}";
    g_lastEventJson = std::move(out);
  } else if (op == 156 && r.Remaining() >= 3) { // SM_LEGION_MEMBERLIST (0x009C)
    const uint8_t isFirst = r.ReadU8();
    const int16_t rawCnt = static_cast<int16_t>(r.ReadU16());
    const bool isLast = rawCnt < 0;
    const uint16_t cnt = DecodeNegCount16(static_cast<uint16_t>(rawCnt));
    std::string mems = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 16; ++i) {
      const uint32_t objId = r.ReadU32();
      const std::string name = r.ReadWStr();
      const uint8_t clsId = r.ReadU8();
      const uint32_t lvl = r.ReadU32();
      const uint8_t rank = r.ReadU8();
      const uint32_t worldId = r.ReadU32();
      const uint8_t online = r.ReadU8();
      const std::string intro = r.ReadWStr();
      const std::string nick = r.ReadWStr();
      const uint32_t lastOn = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      const uint32_t srvId = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      const uint32_t ptsToday = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      const uint32_t ptsTotal = r.Remaining() >= 4 ? r.ReadU32() : 0u;
      if (i > 0) mems.push_back(',');
      char mb[256];
      std::snprintf(
        mb, sizeof(mb),
        "{\"objectId\":%u,\"classId\":%u,\"level\":%u,\"rank\":%u,\"worldId\":%u,\"online\":%s,\"lastOnline\":%u,\"serverId\":%u,\"todayPoints\":%u,\"totalPoints\":%u,\"name\":",
        objId, clsId, lvl, rank, worldId, online ? "true" : "false", lastOn, srvId, ptsToday, ptsTotal
      );
      mems += mb;
      AppendJsonStr(mems, name);
      mems += ",\"selfIntro\":";
      AppendJsonStr(mems, intro);
      mems += ",\"nickname\":";
      AppendJsonStr(mems, nick);
      mems.push_back('}');
    }
    mems.push_back(']');
    g_lastEventJson = std::string("{\"type\":\"SM_LEGION_MEMBERLIST\",\"isFirst\":") +
      (isFirst ? "true" : "false") + ",\"isLast\":" + (isLast ? "true" : "false") + ",\"members\":" + mems + "}";
  } else if (op == 131 && r.Remaining() >= 3) { // SM_FRIEND_LIST (0x0083)
    const uint16_t cnt = DecodeNegCount16(r.ReadU16());
    r.Skip(1);
    std::string fl = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 16; ++i) {
      const uint32_t objId = r.ReadU32();
      const std::string name = r.ReadWStr();
      const uint32_t lvl = r.ReadU32();
      const uint32_t clsId = r.ReadU32();
      const uint8_t online = r.ReadU8();
      const uint32_t mapId = r.ReadU32();
      const uint32_t lastOn = r.ReadU32();
      const std::string note = r.ReadWStr();
      const uint8_t status = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      const std::string memo = r.Remaining() >= 2 ? r.ReadWStr() : "";
      if (i > 0) fl.push_back(',');
      char fb[192];
      std::snprintf(
        fb, sizeof(fb),
        "{\"objectId\":%u,\"level\":%u,\"classId\":%u,\"online\":%s,\"mapId\":%u,\"lastOnline\":%u,\"status\":%u,\"name\":",
        objId, lvl, clsId, online ? "true" : "false", mapId, lastOn, status
      );
      fl += fb;
      AppendJsonStr(fl, name);
      fl += ",\"note\":";
      AppendJsonStr(fl, note);
      fl += ",\"memo\":";
      AppendJsonStr(fl, memo);
      fl.push_back('}');
    }
    fl.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_FRIEND_LIST\",\"friends\":" + fl + "}";
  } else if (op == 222 && r.Remaining() >= 2) { // SM_FRIEND_RESPONSE (0x00DE)
    const std::string tgt = r.ReadWStr();
    const uint8_t code = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    std::string out = "{\"type\":\"SM_FRIEND_RESPONSE\",\"code\":" + std::to_string(code) + ",\"name\":";
    AppendJsonStr(out, tgt);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 225 && r.Remaining() >= 2) { // SM_FRIEND_NOTIFY (0x00E1)
    const std::string tgt = r.ReadWStr();
    const uint8_t code = r.Remaining() >= 1 ? r.ReadU8() : 0u;
    std::string out = "{\"type\":\"SM_FRIEND_NOTIFY\",\"code\":" + std::to_string(code) + ",\"name\":";
    AppendJsonStr(out, tgt);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else if (op == 160 && r.Remaining() >= 2) { // SM_MAIL_SERVICE (0x00A0)
    const uint8_t sid = r.ReadU8();
    if (sid == 0 && r.Remaining() >= 8) {
      const uint16_t tot = r.ReadU16(), unrd = r.ReadU16(), exp = r.ReadU16(), bc = r.ReadU16();
      char buf[160];
      std::snprintf(buf, sizeof(buf), "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":0,\"totalCount\":%u,\"unreadCount\":%u,\"expressCount\":%u,\"blackCloudCount\":%u}", tot, unrd, exp, bc);
      g_lastEventJson = buf;
    } else if (sid == 1 && r.Remaining() >= 1) {
      const uint8_t msgId = r.ReadU8();
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":1,\"mailMessage\":" + std::to_string(msgId) + "}";
    } else if (sid == 2 && r.Remaining() >= 7) {
      const uint32_t pObjId = r.ReadU32();
      (void)r.ReadU8();
      const uint16_t cnt = DecodeNegCount16(r.ReadU16());
      std::string ls = "[";
      for (uint16_t i = 0; i < cnt && r.Remaining() >= 24; ++i) {
        const uint32_t objId = r.ReadU32();
        const std::string sender = r.ReadWStr();
        const std::string title = r.ReadWStr();
        const uint8_t isRead = r.ReadU8();
        const uint32_t ts = r.ReadU32();
        const uint32_t attItemObjId = r.ReadU32();
        const uint64_t kinah = r.ReadU64();
        (void)r.ReadU64(); // 0
        const uint8_t lType = r.ReadU8();
        if (i > 0) ls.push_back(',');
        char lb[224];
        std::snprintf(
          lb, sizeof(lb),
          "{\"objectId\":%u,\"read\":%s,\"timestamp\":%u,\"attachedItemObjId\":%u,\"attachedKinah\":%llu,\"letterType\":%u,\"sender\":",
          objId, isRead ? "true" : "false", ts, attItemObjId, static_cast<unsigned long long>(kinah), lType
        );
        ls += lb;
        AppendJsonStr(ls, sender);
        ls += ",\"title\":";
        AppendJsonStr(ls, title);
        ls.push_back('}');
      }
      ls.push_back(']');
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":2,\"playerObjectId\":" + std::to_string(pObjId) + ",\"letters\":" + ls + "}";
    } else if (sid == 3 && r.Remaining() >= 20) {
      const uint32_t recip = r.ReadU32();
      (void)r.ReadU32();
      (void)r.ReadU32();
      const uint32_t letterId = r.ReadU32();
      (void)r.ReadU32();
      const std::string sender = r.ReadWStr();
      const std::string title = r.ReadWStr();
      const std::string body = r.ReadWStr();
      uint32_t itemObjId = 0, itemTplId = 0;
      uint64_t itemCnt = 1;
      if (r.Remaining() >= 16) {
        const uint32_t v0 = r.ReadU32(), v1 = r.ReadU32(), v2 = r.ReadU32(), v3 = r.ReadU32();
        if (v0 != 0 && v1 != 0 && v2 == 1 && v3 == 0 && r.Remaining() >= 4) {
          itemObjId = v0;
          itemTplId = v1;
          DecodedItemBlobInfo b;
          ParseItemInfoBlob(r, b);
          itemCnt = b.count;
        } else if (r.Remaining() >= 4) {
          r.Skip(4);
        }
      }
      const uint64_t kinah = r.Remaining() >= 8 ? r.ReadU64() : 0ull;
      if (r.Remaining() >= 13) r.Skip(13);
      const uint8_t lType = r.Remaining() >= 1 ? r.ReadU8() : 0u;
      std::string out = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":3,\"recipientId\":" + std::to_string(recip) +
        ",\"objectId\":" + std::to_string(letterId) +
        ",\"attachedItemObjId\":" + std::to_string(itemObjId) +
        ",\"attachedItemId\":" + std::to_string(itemTplId) +
        ",\"attachedItemCount\":" + std::to_string(itemCnt) +
        ",\"attachedKinah\":" + std::to_string(kinah) +
        ",\"letterType\":" + std::to_string(lType) + ",\"sender\":";
      AppendJsonStr(out, sender);
      out += ",\"title\":";
      AppendJsonStr(out, title);
      out += ",\"message\":";
      AppendJsonStr(out, body);
      out.push_back('}');
      g_lastEventJson = std::move(out);
    } else if (sid == 5 && r.Remaining() >= 6) {
      const uint32_t lid = r.ReadU32();
      const uint8_t attT = r.ReadU8();
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":5,\"letterId\":" + std::to_string(lid) + ",\"attachmentType\":" + std::to_string(attT) + "}";
    } else if (sid == 6 && r.Remaining() >= 10) {
      r.Skip(8);
      const uint16_t cnt = r.ReadU16();
      std::string ids = "[";
      for (uint16_t i = 0; i < cnt && r.Remaining() >= 4; ++i) {
        if (i > 0) ids.push_back(',');
        ids += std::to_string(r.ReadU32());
      }
      ids.push_back(']');
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":6,\"deletedIds\":" + ids + "}";
    } else {
      g_lastEventJson = "{\"type\":\"SM_MAIL_SERVICE\",\"serviceId\":" + std::to_string(sid) + "}";
    }
  } else if (op == 145 && r.Remaining() >= 1) { // SM_BROKER_SERVICE (0x0091)
    const uint8_t bType = r.ReadU8();
    if (bType == 0 && r.Remaining() >= 9) { // SEARCHED_ITEMS
      const uint32_t itemsCount = r.ReadU32();
      r.Skip(1);
      const uint16_t startPage = r.ReadU16();
      const uint16_t sentCount = r.ReadU16();
      std::string items = "[";
      for (uint16_t i = 0; i < sentCount && r.Remaining() >= 170; ++i) {
        const uint32_t objId = r.ReadU32();
        const uint32_t tplId = r.ReadU32();
        const uint64_t price = r.ReadU64();
        const uint64_t avgPrice = r.ReadU64();
        const uint64_t cnt = r.ReadU64();
        const uint8_t soulBound = r.ReadU8();
        const uint8_t ench = r.ReadU8();
        if (r.Remaining() >= 136) r.Skip(136); // remaining bytes of EnchantInfoBlobEntry (SIZE=138)
        const std::string seller = r.ReadWStr();
        const std::string creator = r.ReadWStr();
        if (r.Remaining() >= 8) r.Skip(8);
        const uint8_t splitAvail = r.Remaining() >= 1 ? r.ReadU8() : 0u;
        if (i > 0) items.push_back(',');
        char ib[256];
        std::snprintf(
          ib, sizeof(ib),
          "{\"objectId\":%u,\"itemId\":%u,\"price\":%llu,\"averagePrice\":%llu,\"count\":%llu,\"soulBound\":%s,\"enchantLevel\":%u,\"splittingAvailable\":%s,\"seller\":",
          objId, tplId, static_cast<unsigned long long>(price), static_cast<unsigned long long>(avgPrice),
          static_cast<unsigned long long>(cnt), soulBound ? "true" : "false", ench, splitAvail ? "true" : "false"
        );
        items += ib;
        AppendJsonStr(items, seller);
        items += ",\"creator\":";
        AppendJsonStr(items, creator);
        items.push_back('}');
      }
      items.push_back(']');
      g_lastEventJson = "{\"type\":\"SM_BROKER_SERVICE\",\"action\":\"SEARCHED_ITEMS\",\"itemsCount\":" +
        std::to_string(itemsCount) + ",\"startPage\":" + std::to_string(startPage) + ",\"items\":" + items + "}";
    } else if (bType == 1 && r.Remaining() >= 6) { // REGISTERED_ITEMS
      r.Skip(4);
      const uint16_t cnt = r.ReadU16();
      std::string items = "[";
      for (uint16_t i = 0; i < cnt && r.Remaining() >= 170; ++i) {
        const uint32_t objId = r.ReadU32();
        const uint32_t tplId = r.ReadU32();
        const uint64_t price = r.ReadU64();
        const uint64_t itemCnt = r.ReadU64();
        (void)r.ReadU64();
        const uint8_t daysLeft = r.ReadU8();
        if (r.Remaining() >= 138) r.Skip(138);
        const std::string creator = r.ReadWStr();
        if (r.Remaining() >= 8) r.Skip(8);
        const uint8_t splitAvail = r.Remaining() >= 1 ? r.ReadU8() : 0u;
        if (i > 0) items.push_back(',');
        char ib[224];
        std::snprintf(
          ib, sizeof(ib),
          "{\"objectId\":%u,\"itemId\":%u,\"price\":%llu,\"count\":%llu,\"daysLeft\":%u,\"splittingAvailable\":%s,\"creator\":",
          objId, tplId, static_cast<unsigned long long>(price), static_cast<unsigned long long>(itemCnt), daysLeft, splitAvail ? "true" : "false"
        );
        items += ib;
        AppendJsonStr(items, creator);
        items.push_back('}');
      }
      items.push_back(']');
      g_lastEventJson = "{\"type\":\"SM_BROKER_SERVICE\",\"action\":\"REGISTERED_ITEMS\",\"items\":" + items + "}";
    } else if (bType == 4 && r.Remaining() >= 5) { // CANCEL_REGISTERED_ITEM
      const uint8_t unk = r.ReadU8();
      const uint32_t itemId = r.ReadU32();
      g_lastEventJson = "{\"type\":\"SM_BROKER_SERVICE\",\"action\":\"CANCEL\",\"unk\":" + std::to_string(unk) + ",\"itemId\":" + std::to_string(itemId) + "}";
    } else {
      g_lastEventJson = "{\"type\":\"SM_BROKER_SERVICE\",\"packetType\":" + std::to_string(bType) + "}";
    }
  } else if (op == 208 && r.Remaining() >= 3) { // SM_SIEGE_LOCATION_INFO (0x00D0)
    const uint8_t infoType = r.ReadU8();
    const uint16_t cnt = r.ReadU16();
    std::string locs = "[";
    for (uint16_t i = 0; i < cnt && r.Remaining() >= 44; ++i) {
      const uint32_t locId = r.ReadU32();
      const uint32_t legionId = r.ReadU32();
      const uint8_t emblemId = r.ReadU8();
      const uint8_t emblemType = r.ReadU8();
      r.Skip(2);
      r.Skip(4); // argb
      const uint8_t race = r.ReadU8();
      const uint8_t state = r.ReadU8();
      const uint8_t canTp = r.ReadU8();
      const uint8_t nextState = r.ReadU8();
      r.Skip(8);
      const uint32_t ownerSrvId = r.ReadU32();
      const uint32_t protectSec = r.ReadU32();
      const uint32_t resetSec = r.ReadU32();
      const uint32_t occCount = r.ReadU32();
      if (i > 0) locs.push_back(',');
      char sb[256];
      std::snprintf(
        sb, sizeof(sb),
        "{\"locationId\":%u,\"legionId\":%u,\"emblemId\":%u,\"emblemType\":%u,\"race\":%u,\"state\":%u,\"canTeleport\":%s,\"nextState\":%u,\"serverId\":%u,\"protectSeconds\":%u,\"resetSeconds\":%u,\"occupiedCount\":%u}",
        locId, legionId, emblemId, emblemType, race, state, canTp ? "true" : "false", nextState, ownerSrvId, protectSec, resetSec, occCount
      );
      locs += sb;
    }
    locs.push_back(']');
    g_lastEventJson = "{\"type\":\"SM_SIEGE_LOCATION_INFO\",\"infoType\":" + std::to_string(infoType) + ",\"locations\":" + locs + "}";
  } else if (op == 209 && r.Remaining() >= 8) { // SM_SIEGE_LOCATION_STATE (0x00D1)
    const uint32_t locId = r.ReadU32();
    const uint32_t state = r.ReadU32();
    g_lastEventJson = "{\"type\":\"SM_SIEGE_LOCATION_STATE\",\"locationId\":" + std::to_string(locId) + ",\"state\":" + std::to_string(state) + "}";
  } else {
    char msg[96];
    std::snprintf(msg, sizeof(msg), "{\"type\":\"SM_PACKET\",\"opcode\":%u,\"bytes\":%u}", op, (unsigned)r.Remaining());
    g_lastEventJson = msg;
  }
  return true;
}

uint32_t NetGameBuildVersionCheck() {
  ByteWriter w;
  w.WriteU16(192);    // Aion Classic 5.0 protocol version
  w.WriteU16(0);
  w.WriteU32(0);      // windowsEncoding
  w.WriteU32(10);     // windowsVersion
  w.WriteU32(19045);  // windowsSubVersion
  return WrapGameWireTx(242, w.buf); // CM_VERSION_CHECK (0x00F2)
}

uint32_t NetGameBuildL2AuthCheck() {
  ByteWriter w;
  w.WriteU32(g_playOk2);
  w.WriteU32(g_playOk1);
  w.WriteU32(g_accountId);
  w.WriteU32(g_loginOk);
  w.WriteU32(0);
  w.WriteU32(0);
  return WrapGameWireTx(287, w.buf); // CM_L2AUTH_LOGIN_CHECK (0x011F)
}

uint32_t NetGameBuildCharacterList() {
  ByteWriter w;
  w.WriteU32(g_playOk2);
  return WrapGameWireTx(284, w.buf); // CM_CHARACTER_LIST (0x011C)
}

uint32_t NetGameBuildEnterWorld(uint32_t objectId) {
  ByteWriter w;
  w.WriteU32(objectId);
  return WrapGameWireTx(234, w.buf); // CM_ENTER_WORLD (0x00EA)
}

uint32_t NetGameBuildLevelReady() {
  return WrapGameWireTx(235, {}); // CM_LEVEL_READY (0x00EB)
}

uint32_t NetGameBuildCreateCharacterWithAppearance(
    const char* accountName,
    const char* charName,
    uint8_t gender,
    uint8_t race,
    uint8_t classId,
    const uint8_t* appearance76,
    uint8_t createType) {
  ByteWriter w;
  w.WriteU32(g_accountId);
  w.WriteWStr(accountName ? accountName : "");
  // CHARNAME_MAX_LENGTH = 25 -> 26 UTF-16LE units (52 bytes) matching AbstractCharacterEditPacket.readS(25)
  std::vector<uint16_t> fixedName(26, 0);
  if (charName) {
    ByteWriter nw;
    nw.WriteWStr(charName);
    const size_t nUnits = std::min<size_t>(25, nw.buf.size() / 2);
    for (size_t i = 0; i < nUnits; ++i) {
      fixedName[i] = static_cast<uint16_t>(nw.buf[i * 2]) | (static_cast<uint16_t>(nw.buf[i * 2 + 1]) << 8);
    }
    fixedName[nUnits] = 0;
  }
  for (uint16_t ch : fixedName) w.WriteU16(ch);
  w.WriteU32(gender);
  w.WriteU32(race);
  w.WriteU32(classId);
  if (appearance76) {
    w.WriteBytes(appearance76, 76);
  } else {
    w.WriteU32(0);
    w.WriteU32(0xFFDFC4B4u);
    w.WriteU32(0xFF3A2820u);
    w.WriteU32(0xFF446688u);
    w.WriteU32(0xFFB56969u);
    w.WriteU8(1);
    w.WriteU16(1);
    w.WriteZeros(49);
    w.WriteF32(1.0f);
  }
  w.WriteU8(createType); // type=0 (create now), type=1 (open creation screen)
  return WrapGameWireTx(285, w.buf); // CM_CREATE_CHARACTER (0x011D / 0x0115 alias)
}

uint32_t NetGameBuildCreateCharacter(
    const char* accountName,
    const char* charName,
    uint8_t gender,
    uint8_t race,
    uint8_t classId,
    uint32_t heightPercent) {
  ByteWriter app;
  app.WriteU32(0); // voice
  app.WriteU32(0xFFDFC4B4u); // skinRGB
  app.WriteU32(0xFF3A2820u); // hairRGB
  app.WriteU32(0xFF446688u); // eyeRGB
  app.WriteU32(0xFFB56969u); // lipRGB
  app.WriteU8(1); // face
  app.WriteU16(1); // hair
  app.WriteZeros(49); // sliders
  const float hScale = static_cast<float>(std::max<uint32_t>(85, std::min<uint32_t>(115, heightPercent ? heightPercent : 100))) * 0.01f;
  app.WriteF32(hScale);
  return NetGameBuildCreateCharacterWithAppearance(accountName, charName, gender, race, classId, app.buf.data(), 0);
}

uint32_t NetGameBuildCharacterPasskey(uint8_t type, const uint8_t* passkey48, const uint8_t* newPasskey48) {
  ByteWriter w;
  w.WriteU8(type);
  w.WriteU8(0); // unk
  if (passkey48) w.WriteBytes(passkey48, 48);
  else w.WriteZeros(48);
  if (type == 2) {
    if (newPasskey48) w.WriteBytes(newPasskey48, 48);
    else w.WriteZeros(48);
  }
  return WrapGameWireTx(0x01A0u, w.buf); // CM_CHARACTER_PASSKEY (wire 0x01A0 / dec 0x00D2)
}

uint32_t NetGameBuildCheckNickname(const char* nickname) {
  ByteWriter w;
  w.WriteWStr(nickname ? nickname : "");
  return WrapGameWireTx(0x0143u, w.buf); // CM_CHECK_NICKNAME (wire 0x0143 / dec 0x00B1)
}

uint32_t NetGameBuildDeleteCharacter(uint32_t objectId) {
  ByteWriter w;
  w.WriteU32(g_playOk2);
  w.WriteU32(objectId);
  return WrapGameWireTx(282, w.buf); // CM_DELETE_CHARACTER (0x011A)
}

uint32_t NetGameBuildRestoreCharacter(uint32_t objectId) {
  ByteWriter w;
  w.WriteU32(g_playOk2);
  w.WriteU32(objectId);
  return WrapGameWireTx(283, w.buf); // CM_RESTORE_CHARACTER (0x011B)
}

uint32_t NetGameBuildMove(float x, float y, float z, uint8_t heading, uint8_t mask, float x2, float y2, float z2) {
  ByteWriter w;
  w.WriteF32(x);
  w.WriteF32(y);
  w.WriteF32(z);
  w.WriteU8(heading);
  w.WriteU8(mask);
  if ((mask & 0xC0u) == 0xC0u) {
    if ((mask & 0x20u) == 0x20u) {
      w.WriteF32(x2);
      w.WriteF32(y2);
      w.WriteF32(z2);
    } else {
      w.WriteF32(x2 - x);
      w.WriteF32(y2 - y);
      w.WriteF32(z2 - z);
    }
  }
  return WrapGameWireTx(194, w.buf); // CM_MOVE (0x00C2)
}

uint32_t NetGameBuildTargetSelect(uint32_t targetObjectId, uint8_t selectTargetOfTarget) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU8(selectTargetOfTarget ? 1 : 0);
  return WrapGameWireTx(0x00CDu, w.buf); // CM_TARGET_SELECT (AionPacketHandlerFactory: 0x00CD across all shards)
}

uint32_t NetGameBuildChat(uint8_t chatType, const char* utf8Message) {
  ByteWriter w;
  w.WriteU8(chatType);
  w.WriteWStr(utf8Message ? utf8Message : "");
  return WrapGameWireTx(233, w.buf); // CM_CHAT_MESSAGE_PUBLIC (0x00E9)
}

uint32_t NetGameBuildPing() {
  return WrapGameWireTx(198, {}); // CM_PING (0x00C6)
}

uint32_t NetGameBuildTimeCheck(uint32_t nanoTime, uint8_t stat) {
  ByteWriter w;
  w.WriteU32(nanoTime);
  w.WriteU8(stat);
  w.WriteU32(0u);
  w.WriteU32(0u);
  return WrapGameWireTx(0x00E0u, w.buf); // CM_TIME_CHECK (wire 0x00E0 / dec 0x0012)
}

uint32_t NetGameBuildClientPingState(uint8_t stateType, uint32_t value) {
  ByteWriter w;
  w.WriteU8(stateType);
  w.WriteU32(value);
  return WrapGameWireTx(0x0222u, w.buf); // CM_CLIENT_PING_STATE (wire 0x0222 / dec 0x0150)
}

uint32_t NetGameBuildProtocolPingAck(uint32_t token, const char* version) {
  ByteWriter w;
  w.WriteU32(token);
  const char* v = (version && *version) ? version : "2/0/0";
  w.WriteBytes(reinterpret_cast<const uint8_t*>(v), std::strlen(v) + 1);
  return WrapGameWireTx(0x01D0u, w.buf); // CM_PROTOCOL_PING_ACK (wire 0x01D0 / dec 0x0122)
}

uint32_t NetGameBuildUiSettingsBegin() {
  return WrapGameWireTx(0x00E6u, {}); // CM_UI_SETTINGS_BEGIN (wire 0x00E6)
}

uint32_t NetGameBuildUiSettings(uint8_t settingsType, const uint8_t* data, uint32_t len) {
  ByteWriter w;
  w.WriteU8(settingsType);
  w.WriteU16(0x1C00u);
  w.WriteU16(static_cast<uint16_t>(std::min<uint32_t>(len, 0x1C00u)));
  if (data && len > 0) {
    w.WriteBytes(data, std::min<uint32_t>(len, 0x1C00u));
  }
  return WrapGameWireTx(0x00E8u, w.buf); // CM_UI_SETTINGS (wire 0x00E8 / dec 0x001A)
}

uint32_t NetGameBuildCustomSettings(uint16_t display, uint16_t deny) {
  ByteWriter w;
  w.WriteU16(display);
  w.WriteU16(deny);
  return WrapGameWireTx(0x009Eu, w.buf); // CM_CUSTOM_SETTINGS (wire 0x009E / dec 0xFFE4)
}

uint32_t NetGameBuildMoveEx(float x, float y, float z, uint8_t heading, uint8_t mask, float x2, float y2, float z2, uint8_t glideFlag, uint8_t geyserId) {
  ByteWriter w;
  w.WriteF32(x);
  w.WriteF32(y);
  w.WriteF32(z);
  w.WriteU8(heading);
  w.WriteU8(mask);
  if ((mask & 0xC0u) == 0xC0u) {
    if ((mask & 0x20u) == 0x20u) {
      w.WriteF32(x2);
      w.WriteF32(y2);
      w.WriteF32(z2);
    } else {
      w.WriteF32(x2 - x);
      w.WriteF32(y2 - y);
      w.WriteF32(z2 - z);
    }
  }
  if ((mask & 0x04u) != 0u) {
    w.WriteU8(glideFlag);
    if (glideFlag == 4u) w.WriteU8(geyserId);
  }
  return WrapGameWireTx(194, w.buf); // CM_MOVE (0x00C2)
}

uint32_t NetGameBuildMoveInAir(float x, float y, float z, uint8_t heading, float dx, float dy, float dz) {
  ByteWriter w;
  w.WriteF32(x);
  w.WriteF32(y);
  w.WriteF32(z);
  w.WriteU8(heading);
  w.WriteF32(dx);
  w.WriteF32(dy);
  w.WriteF32(dz);
  return WrapGameWireTx(0x00C3u, w.buf); // CM_MOVE_IN_AIR (0x00C3)
}

uint32_t NetGameBuildAttack(uint32_t targetObjectId, uint8_t attackNo, uint16_t timeMs, uint8_t attackType) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU8(attackNo);
  w.WriteU16(timeMs);
  w.WriteU8(attackType);
  return WrapGameWireTx(0x00D2u, w.buf); // CM_ATTACK (wire 0x00D2)
}

uint32_t NetGameBuildCastSpell(uint16_t spellId, uint8_t level, uint8_t targetType, uint32_t targetObjectId, float tx, float ty, float tz, uint16_t hitTimeMs, uint32_t unk) {
  ByteWriter w;
  w.WriteU16(spellId);
  w.WriteU8(level);
  w.WriteU8(targetType);
  if (targetType == 1u) {
    w.WriteF32(tx);
    w.WriteF32(ty);
    w.WriteF32(tz);
  } else if (targetType == 2u) {
    w.WriteF32(tx);
    w.WriteF32(ty);
    w.WriteF32(tz);
    for (int i = 0; i < 8; ++i) w.WriteF32(0.0f);
  } else {
    w.WriteU32(targetObjectId);
  }
  w.WriteU16(hitTimeMs);
  w.WriteU32(unk);
  return WrapGameWireTx(0x00D3u, w.buf); // CM_CASTSPELL (wire 0x00D3)
}

uint32_t NetGameBuildEmotion(uint8_t emotionType, uint32_t targetOrArg, uint16_t emoteCode, float x, float y, float z, uint8_t heading) {
  ByteWriter w;
  w.WriteU8(emotionType);
  if (emotionType == 21u) {
    w.WriteU16(emoteCode);
    w.WriteU32(targetOrArg);
  } else if (emotionType == 4u || emotionType == 5u) {
    w.WriteF32(x);
    w.WriteF32(y);
    w.WriteF32(z);
    w.WriteU8(heading);
  } else if (emotionType == 52u) {
    w.WriteU8(heading);
  } else if (emotionType == 53u || emotionType == 55u) {
    w.WriteU32(targetOrArg);
  }
  return WrapGameWireTx(0x00C9u, w.buf); // CM_EMOTION (wire 0x00C9)
}

uint32_t NetGameBuildRevive(uint8_t reviveType) {
  ByteWriter w;
  w.WriteU8(reviveType);
  return WrapGameWireTx(0x00E7u, w.buf); // CM_REVIVE (wire 0x00E7 / dec 0x000D)
}

uint32_t NetGameBuildWindstream(uint32_t teleportId, uint32_t distance, uint32_t state) {
  ByteWriter w;
  w.WriteU32(teleportId);
  w.WriteU32(distance);
  w.WriteU32(state);
  return WrapGameWireTx(0x013Cu, w.buf); // CM_WINDSTREAM (wire 0x013C)
}

uint32_t NetGameBuildEquipItem(uint8_t action, uint32_t slotLo, uint32_t slotHi, uint32_t itemObjId, uint8_t subSlot) {
  ByteWriter w;
  w.WriteU8(action);
  w.WriteU32(slotLo);
  w.WriteU32(slotHi);
  w.WriteU32(itemObjId);
  w.WriteU8(subSlot);
  return WrapGameWireTx(0x00C4u, w.buf); // CM_EQUIP_ITEM (wire 0x00C4 / dec 0x002E)
}

uint32_t NetGameBuildMoveItem(uint32_t itemObjId, uint8_t sourceStorage, uint8_t destStorage, uint16_t slot) {
  ByteWriter w;
  w.WriteU32(itemObjId);
  w.WriteU8(sourceStorage);
  w.WriteU8(destStorage);
  w.WriteU16(slot);
  return WrapGameWireTx(0x014Eu, w.buf); // CM_MOVE_ITEM (wire 0x014E / dec 0x00B4)
}

uint32_t NetGameBuildSplitItem(uint32_t srcObjId, uint32_t amountLo, uint32_t amountHi, uint8_t srcStorage, uint32_t dstObjId, uint8_t dstStorage, uint16_t slot) {
  ByteWriter w;
  w.WriteU32(srcObjId);
  w.WriteU32(amountLo);
  w.WriteU32(amountHi);
  w.WriteU8(srcStorage);
  w.WriteU32(dstObjId);
  w.WriteU8(dstStorage);
  w.WriteU16(slot);
  return WrapGameWireTx(0x014Fu, w.buf); // CM_SPLIT_ITEM (wire 0x014F / dec 0x00B5)
}

uint32_t NetGameBuildUseItem(uint32_t uniqueItemId, uint8_t useType, uint32_t arg1, uint32_t arg2) {
  ByteWriter w;
  w.WriteU32(uniqueItemId);
  w.WriteU8(useType);
  if (useType == 2u || useType == 5u) {
    w.WriteU32(arg1);
  } else if (useType == 6u) {
    w.WriteU32(arg1);
    w.WriteU32(arg2);
  }
  return WrapGameWireTx(0x00C7u, w.buf); // CM_USE_ITEM (wire 0x00C7 / dec 0x002D)
}

uint32_t NetGameBuildShowDialog(uint32_t targetObjectId) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  return WrapGameWireTx(0x00F6u, w.buf); // CM_SHOW_DIALOG (wire 0x00F6 / dec 0xFFFC)
}

uint32_t NetGameBuildDialogSelect(uint32_t targetObjectId, uint16_t dialogActionId, uint16_t rewardIndex, uint16_t lastPage, uint32_t questId, uint16_t unk) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU16(dialogActionId);
  w.WriteU16(rewardIndex);
  w.WriteU16(lastPage);
  w.WriteU32(questId);
  w.WriteU16(unk);
  return WrapGameWireTx(0x00F4u, w.buf); // CM_DIALOG_SELECT (wire 0x00F4 / dec 0xFFFE)
}

uint32_t NetGameBuildCloseDialog(uint32_t targetObjectId) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  return WrapGameWireTx(0x00F7u, w.buf); // CM_CLOSE_DIALOG (wire 0x00F7 / dec 0xFFFD)
}

uint32_t NetGameBuildDeleteQuest(uint32_t questId) {
  ByteWriter w;
  w.WriteU32(questId);
  return WrapGameWireTx(0x0122u, w.buf); // CM_DELETE_QUEST (wire 0x0122 / dec 0x0050)
}

uint32_t NetGameBuildStartLoot(uint32_t targetObjectId, uint8_t action) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU8(action);
  return WrapGameWireTx(0x0118u, w.buf); // CM_START_LOOT (wire 0x0118 / dec 0x006A)
}

uint32_t NetGameBuildLootItem(uint32_t targetObjectId, uint32_t index) {
  ByteWriter w;
  w.WriteU32(targetObjectId);
  w.WriteU32(index);
  return WrapGameWireTx(0x0119u, w.buf); // CM_LOOT_ITEM (wire 0x0119 / dec 0x006B)
}

uint32_t NetGameBuildBuyItemList(uint32_t sellerObjId, uint16_t tradeActionId, uint16_t count, const uint32_t* tuples4Ptr) {
  ByteWriter w;
  w.WriteU32(sellerObjId);
  w.WriteU16(tradeActionId);
  const uint16_t safeCount = (tuples4Ptr && count <= 36u) ? count : 0u;
  w.WriteU16(safeCount);
  for (uint16_t i = 0; i < safeCount; ++i) {
    const uint32_t* t = tuples4Ptr + static_cast<size_t>(i) * 4u;
    w.WriteU32(t[0]); // itemId / objectId
    w.WriteU32(t[1]); // count lo
    w.WriteU32(t[2]); // count hi
    w.WriteU32(t[3]); // tabId
  }
  return WrapGameWireTx(0x00C1u, w.buf); // CM_BUY_ITEM (wire 0x00C1 / dec 0x0033)
}

uint32_t NetGameBuildShowMap() {
  ByteWriter w;
  w.WriteU8(0u);
  return WrapGameWireTx(0x01AFu, w.buf); // CM_SHOW_MAP (wire 0x01AF / dec 0x00D5)
}

// ---------- Etapa 8: ChatServer (:10241) Binary Framing & Codecs ----------
bool NetChatDecodeServerPacket(const uint8_t* bodyData, size_t bodyLen) {
  if (!bodyData || bodyLen < 1) return false;
  ByteReader r{bodyData, bodyLen, 0};
  const uint8_t op = r.ReadU8();
  if (op == 0x31) { // SM_CHAT_INI (0x4031)
    g_lastEventJson = "{\"type\":\"SM_CHAT_INI\",\"ok\":true}";
  } else if (op == 0x02) { // SM_PLAYER_AUTH_RESPONSE (0x4002)
    g_lastEventJson = "{\"type\":\"SM_PLAYER_AUTH_RESPONSE\",\"ok\":true}";
  } else if (op == 0x11 && r.Remaining() >= 9) { // SM_CHANNEL_RESPONSE (0x4011)
    (void)r.ReadU8(); // 0x40
    const uint32_t reqId = r.ReadU32();
    (void)r.ReadU16();
    const uint32_t channelId = r.ReadU32();
    char buf[160];
    std::snprintf(buf, sizeof(buf), "{\"type\":\"SM_CHANNEL_RESPONSE\",\"requestId\":%u,\"channelId\":%u}", reqId, channelId);
    g_lastEventJson = buf;
  } else if (op == 0x1A && r.Remaining() >= 24) { // SM_CHANNEL_CHATTING (0x001A)
    (void)r.ReadU8();
    r.Skip(8);
    const uint32_t channelId = r.ReadU32();
    const uint32_t senderClientId = r.ReadU32();
    r.Skip(5);
    const uint16_t idUnits = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    const std::string ident = r.ReadWStrUnits(idUnits);
    const uint16_t txtUnits = r.Remaining() >= 2 ? r.ReadU16() : 0u;
    const std::string text = r.ReadWStrUnits(txtUnits);
    std::string senderName = ident;
    const size_t atPos = ident.find('@');
    if (atPos != std::string::npos) senderName = ident.substr(0, atPos);
    std::string out = "{\"type\":\"SM_CHANNEL_CHATTING\",\"channelId\":" + std::to_string(channelId) +
      ",\"senderClientId\":" + std::to_string(senderClientId) + ",\"senderName\":";
    AppendJsonStr(out, senderName);
    out += ",\"identifier\":";
    AppendJsonStr(out, ident);
    out += ",\"text\":";
    AppendJsonStr(out, text);
    out.push_back('}');
    g_lastEventJson = std::move(out);
  } else {
    g_lastEventJson = "{\"type\":\"SM_CHAT_OP\",\"opcode\":" + std::to_string(op) + "}";
  }
  return true;
}

uint32_t NetChatBuildIni() {
  ByteWriter w;
  w.WriteU8(0x40u);
  w.WriteU16(0u);
  w.WriteU32(0u);
  w.WriteU32(0u);
  w.WriteU32(0u);
  return WrapChatTx(0x30u, w.buf); // CM_CHAT_INI (0x4030)
}

uint32_t NetChatBuildSignatureLogin(
  uint8_t gameServerId,
  uint32_t playerId,
  const char* identifierUtf8,
  const char* accountNameUtf8,
  const uint8_t* tokenBytes,
  size_t tokenLen
) {
  ByteWriter w;
  w.WriteU16(0x0040u); // '@' UTF-16LE separator
  w.WriteU8(0u);
  w.WriteU32(1u);
  w.WriteU16(4u);
  (void)w.WriteWStrNoNull("AION");
  w.WriteU32(27u);
  w.WriteU32(gameServerId);
  w.WriteU32(0u);
  w.WriteU32(playerId);
  w.WriteU32(0u);
  w.WriteU32(0u);
  w.WriteU32(0u);
  const size_t idLenPos = w.buf.size();
  w.WriteU16(0u);
  const uint16_t idUnits = w.WriteWStrNoNull(identifierUtf8 ? identifierUtf8 : "");
  w.buf[idLenPos] = static_cast<uint8_t>(idUnits & 0xFF);
  w.buf[idLenPos + 1] = static_cast<uint8_t>((idUnits >> 8) & 0xFF);
  const size_t accLenPos = w.buf.size();
  w.WriteU16(0u);
  const uint16_t accUnits = w.WriteWStrNoNull(accountNameUtf8 ? accountNameUtf8 : "");
  w.buf[accLenPos] = static_cast<uint8_t>(accUnits & 0xFF);
  w.buf[accLenPos + 1] = static_cast<uint8_t>((accUnits >> 8) & 0xFF);
  const uint16_t safeTokLen = static_cast<uint16_t>(std::min<size_t>(256u, tokenLen));
  w.WriteU16(safeTokLen);
  if (tokenBytes && safeTokLen > 0) w.WriteBytes(tokenBytes, safeTokLen);
  return WrapChatTx(0x05u, w.buf); // CM_PLAYER_AUTH (0x4005)
}

uint32_t NetChatBuildJoinChannel(uint32_t requestId, const char* channelIdentifierUtf8) {
  ByteWriter w;
  w.WriteU8(0x40u);
  w.WriteU16(0u);
  w.WriteU32(requestId);
  w.WriteZeros(16);
  const size_t lenPos = w.buf.size();
  w.WriteU16(0u);
  const uint16_t units = w.WriteWStrNoNull(channelIdentifierUtf8 ? channelIdentifierUtf8 : "");
  w.buf[lenPos] = static_cast<uint8_t>(units & 0xFF);
  w.buf[lenPos + 1] = static_cast<uint8_t>((units >> 8) & 0xFF);
  w.WriteU32(0u);
  return WrapChatTx(0x10u, w.buf); // CM_CHANNEL_REQUEST (0x4010)
}

uint32_t NetChatBuildLeaveChannel(uint32_t channelId) {
  ByteWriter w;
  w.WriteU8(0u);
  w.WriteU16(0u);
  w.WriteZeros(16);
  w.WriteU32(channelId);
  return WrapChatTx(0x12u, w.buf); // CM_CHANNEL_LEAVE (0x0012)
}

uint32_t NetChatBuildChannelMessage(uint32_t channelId, const char* textUtf8) {
  ByteWriter w;
  w.WriteU16(0u);
  w.WriteU8(0u);
  w.WriteZeros(16);
  w.WriteU32(channelId);
  w.WriteU8(0u);
  const size_t lenPos = w.buf.size();
  w.WriteU16(0u);
  const uint16_t units = w.WriteWStrNoNull(textUtf8 ? textUtf8 : "");
  w.buf[lenPos] = static_cast<uint8_t>(units & 0xFF);
  w.buf[lenPos + 1] = static_cast<uint8_t>((units >> 8) & 0xFF);
  return WrapChatTx(0x18u, w.buf); // CM_CHANNEL_MESSAGE
}

uint32_t NetChatBuildPing() {
  ByteWriter w;
  w.WriteU8(0u);
  w.WriteU16(0u);
  w.WriteZeros(16);
  return WrapChatTx(0xFFu, w.buf); // CM_PING (0x00FF)
}

// ---------- Etapa 8: GameServer Domain G-H TX Builders ----------
uint32_t NetGameBuildChatAuth(uint32_t playerObjectId) {
  ByteWriter w;
  w.WriteU32(playerObjectId);
  w.WriteZeros(6);
  return WrapGameWireTx(0x017Cu, w.buf); // CM_CHAT_AUTH (wire 0x017C / dec 0x0086)
}

uint32_t NetGameBuildPlayMovieEnd(uint8_t type, uint32_t targetObjectId, uint32_t questId, uint32_t movieId, uint8_t canSkip) {
  ByteWriter w;
  w.WriteU8(type ? 1u : 0u);
  w.WriteU32(targetObjectId);
  w.WriteU32(questId);
  w.WriteU32(movieId);
  w.WriteU8(0u);
  w.WriteU8(canSkip ? 0u : 1u);
  return WrapGameWireTx(0x0123u, w.buf); // CM_PLAY_MOVIE_END (wire 0x0123 / dec 0x0051)
}

uint32_t NetGameBuildQuestionResponse(uint32_t questionId, uint8_t response, uint32_t senderId) {
  ByteWriter w;
  w.WriteU32(questionId);
  w.WriteU8(response);
  w.WriteU8(0u);
  w.WriteU16(0u);
  w.WriteU32(senderId);
  w.WriteU32(0u);
  w.WriteU16(0u);
  return WrapGameWireTx(0x00C0u, w.buf); // CM_QUESTION_RESPONSE (wire 0x00C0 / dec 0x0032)
}

uint32_t NetGameBuildInviteToGroup(uint8_t inviteType, const char* playerNameUtf8) {
  ByteWriter w;
  w.WriteU8(inviteType);
  w.WriteWStr(playerNameUtf8 ? playerNameUtf8 : "");
  return WrapGameWireTx(0x0113u, w.buf); // CM_INVITE_TO_GROUP (wire 0x0113 / dec 0x0061)
}

uint32_t NetGameBuildLegionAction(uint8_t exOpcode, uint32_t arg1, const char* str1Utf8, const char* str2Utf8) {
  ByteWriter w;
  w.WriteU8(exOpcode);
  if (exOpcode == 0x00 || exOpcode == 0x01 || exOpcode == 0x04 || exOpcode == 0x05 || exOpcode == 0x06 || exOpcode == 0x09 || exOpcode == 0x0A) {
    w.WriteU32(arg1);
    w.WriteWStr(str1Utf8 ? str1Utf8 : "");
  } else if (exOpcode == 0x0F) {
    w.WriteWStr(str1Utf8 ? str1Utf8 : "");
    w.WriteWStr(str2Utf8 ? str2Utf8 : "");
  } else if (exOpcode == 0x13) {
    w.WriteU32(arg1);
    w.WriteU32(static_cast<uint32_t>(str1Utf8 ? std::strtoul(str1Utf8, nullptr, 10) : 0ul));
  } else if (exOpcode == 0x15 || exOpcode == 0x11 || exOpcode == 0x12) {
    w.WriteU32(arg1);
  } else {
    w.WriteU32(arg1);
    w.WriteU16(0u);
  }
  return WrapGameWireTx(0x00FFu, w.buf); // CM_LEGION (wire 0x00FF / dec 0x0005)
}

uint32_t NetGameBuildFriendAdd(const char* targetNameUtf8, const char* messageUtf8) {
  ByteWriter w;
  w.WriteWStr(targetNameUtf8 ? targetNameUtf8 : "");
  w.WriteWStr(messageUtf8 ? messageUtf8 : "");
  return WrapGameWireTx(0x013Du, w.buf); // CM_FRIEND_ADD (wire 0x013D / dec 0x0047)
}

uint32_t NetGameBuildFriendDel(const char* targetNameUtf8) {
  ByteWriter w;
  w.WriteWStr(targetNameUtf8 ? targetNameUtf8 : "");
  return WrapGameWireTx(0x0102u, w.buf); // CM_FRIEND_DEL (wire 0x0102 / dec 0x0070)
}

uint32_t NetGameBuildCheckMailList(uint8_t expressOnly) {
  ByteWriter w;
  w.WriteU8(expressOnly ? 1u : 0u);
  return WrapGameWireTx(0x0167u, w.buf); // CM_CHECK_MAIL_LIST (wire 0x0167 / dec 0x008D)
}

uint32_t NetGameBuildReadMail(uint32_t mailObjId) {
  ByteWriter w;
  w.WriteU32(mailObjId);
  return WrapGameWireTx(0x0164u, w.buf); // CM_READ_MAIL (wire 0x0164 / dec 0x008E)
}

uint32_t NetGameBuildSendMail(
  const char* toUtf8, const char* titleUtf8, const char* msgUtf8,
  uint32_t itemObjId, uint32_t itemCount, uint32_t kinahLo, uint32_t kinahHi, uint8_t letterType
) {
  ByteWriter w;
  w.WriteWStr(toUtf8 ? toUtf8 : "");
  w.WriteWStr(titleUtf8 ? titleUtf8 : "");
  w.WriteWStr(msgUtf8 ? msgUtf8 : "");
  w.WriteU32(itemObjId);
  w.WriteU64(static_cast<uint64_t>(itemCount));
  w.WriteU32(kinahLo);
  w.WriteU32(kinahHi);
  w.WriteU8(letterType);
  return WrapGameWireTx(0x017Eu, w.buf); // CM_SEND_MAIL (wire 0x017E / dec 0x0084)
}

uint32_t NetGameBuildGetMailAttachment(uint32_t mailObjId, uint8_t attachmentType) {
  ByteWriter w;
  w.WriteU32(mailObjId);
  w.WriteU8(attachmentType);
  return WrapGameWireTx(0x016Au, w.buf); // CM_GET_MAIL_ATTACHMENT (wire 0x016A / dec 0x0098)
}

uint32_t NetGameBuildDeleteMail(uint32_t mailObjId) {
  ByteWriter w;
  w.WriteU16(1u);
  w.WriteU32(mailObjId);
  w.WriteU8(0u);
  return WrapGameWireTx(0x016Bu, w.buf); // CM_DELETE_MAIL (wire 0x016B / dec 0x0099)
}

uint32_t NetGameBuildBrokerList(uint32_t brokerObjId, uint8_t sortType, uint16_t page, uint16_t listMask) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU8(sortType);
  w.WriteU16(page);
  w.WriteU16(listMask);
  return WrapGameWireTx(0x0139u, w.buf); // CM_BROKER_LIST (wire 0x0139 / dec 0x004B)
}

uint32_t NetGameBuildBrokerRegistered(uint32_t brokerObjId) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  return WrapGameWireTx(0x0137u, w.buf); // CM_BROKER_REGISTERED (wire 0x0137 / dec 0x003D)
}

uint32_t NetGameBuildBrokerSettleList(uint32_t brokerObjId, uint16_t startPage) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU16(startPage);
  return WrapGameWireTx(0x0173u, w.buf); // CM_BROKER_SETTLE_LIST (wire 0x0173 / dec 0x0081)
}

uint32_t NetGameBuildBrokerSettleAccount(uint32_t brokerObjId) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  return WrapGameWireTx(0x0170u, w.buf); // CM_BROKER_SETTLE_ACCOUNT (wire 0x0170 / dec 0x0082)
}

uint32_t NetGameBuildBrokerBuyItem(uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t countLo, uint32_t countHi) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU32(itemUniqueId);
  w.WriteU32(countLo);
  w.WriteU32(countHi);
  return WrapGameWireTx(0x0134u, w.buf); // CM_BUY_BROKER_ITEM (wire 0x0134 / dec 0x003E)
}

uint32_t NetGameBuildBrokerRegisterItem(
  uint32_t brokerObjId, uint32_t itemUniqueId, uint32_t priceLo, uint32_t priceHi, uint32_t countLo, uint32_t countHi, uint8_t splitAvail
) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU32(itemUniqueId);
  w.WriteU32(priceLo);
  w.WriteU32(priceHi);
  w.WriteU32(countLo);
  w.WriteU32(countHi);
  w.WriteU8(splitAvail ? 1u : 0u);
  return WrapGameWireTx(0x0135u, w.buf); // CM_REGISTER_BROKER_ITEM (wire 0x0135 / dec 0x003F)
}

uint32_t NetGameBuildBrokerCancel(uint32_t brokerObjId, uint32_t brokerItemId) {
  ByteWriter w;
  w.WriteU32(brokerObjId);
  w.WriteU32(brokerItemId);
  return WrapGameWireTx(0x0172u, w.buf); // CM_BROKER_CANCEL_REGISTERED (wire 0x0172 / dec 0x0080)
}

void NetSetSessionKeys(uint32_t accountId, uint32_t loginOk, uint32_t playOk1, uint32_t playOk2, uint8_t serverId) {
  g_accountId = accountId;
  g_loginOk = loginOk;
  g_playOk1 = playOk1;
  g_playOk2 = playOk2;
  g_selectedServerId = serverId;
  g_loginAuthed = (accountId != 0);
}

const uint8_t* NetGetTxFramePtr() { return g_txFrame.empty() ? nullptr : g_txFrame.data(); }
uint32_t NetGetTxFrameSize() { return static_cast<uint32_t>(g_txFrame.size()); }
const char* NetGetLastEventJson() { return g_lastEventJson.c_str(); }
const char* NetGetStatusSummary() { return g_statusSummary.c_str(); }
uint32_t NetGetAccountId() { return g_accountId; }
uint32_t NetGetLoginOk() { return g_loginOk; }
uint32_t NetGetPlayOk1() { return g_playOk1; }
uint32_t NetGetPlayOk2() { return g_playOk2; }
uint32_t NetGetSelectedWorldId() { return g_selectedWorldId; }
uint32_t NetGetStateFlags() {
  return (g_loginAuthed ? 1u : 0u) | (g_gameKeyReady ? 2u : 0u) | (g_inGame ? 4u : 0u);
}

const uint8_t* WorldGetSnapshotsPtr() {
  return g_worldSnapshots.empty() ? nullptr : reinterpret_cast<const uint8_t*>(g_worldSnapshots.data());
}
uint32_t WorldGetSnapshotCount() { return static_cast<uint32_t>(g_worldSnapshots.size()); }
uint32_t WorldGetSnapshotStride() { return static_cast<uint32_t>(sizeof(WasmEntitySnapshot)); }
uint32_t WorldGetSnapshotVersion() { return g_worldSnapshotSeq; }
uint32_t WorldGetSpawnVersion() { return g_worldSpawnSeq; }

const char* WorldGetEntityMetaJson(uint32_t objectId) {
  auto it = g_worldEntities.find(objectId);
  if (it == g_worldEntities.end()) return "";
  const auto& e = it->second;
  std::string out = "{\"objectId\":" + std::to_string(e.serverObjId) +
    ",\"customDisplay\":" + std::to_string(e.customDisplay) +
    ",\"customDeny\":" + std::to_string(e.customDeny) + ",\"name\":";
  AppendJsonStr(out, e.name);
  AppendEntityAppearanceJson(out, e.appearance);
  AppendVisibleItemsJson(out, e.visibleItems);
  out.push_back('}');
  g_entityMetaJsonTmp = std::move(out);
  return g_entityMetaJsonTmp.c_str();
}

uint32_t WorldGetEntityCount() { return static_cast<uint32_t>(g_worldEntities.size()); }
const char* WorldGetEntitiesJson() {
  std::string out = "[";
  bool first = true;
  for (const auto& s : g_worldSnapshots) {
    auto it = g_worldEntities.find(s.objectId);
    if (it == g_worldEntities.end()) continue;
    const auto& e = it->second;
    if (!first) out.push_back(',');
    first = false;
    char buf[384];
    std::snprintf(
      buf, sizeof(buf),
      "{\"objectId\":%u,\"entityId\":%d,\"isNpc\":%s,\"templateId\":%u,\"l10nId\":%u,\"race\":%u,\"classId\":%u,\"gender\":%u,\"hpPct\":%u,\"level\":%u,\"x\":%.3f,\"y\":%.3f,\"z\":%.3f,\"destX\":%.3f,\"destY\":%.3f,\"destZ\":%.3f,\"vx\":%.3f,\"vy\":%.3f,\"vz\":%.3f,\"heading\":%u,\"mask\":%u,\"glideFlag\":%u,\"name\":",
      e.serverObjId, e.localEntityId, e.isNpc ? "true" : "false", e.templateId, e.l10nId,
      e.race, e.playerClass, e.gender, e.hpPct, e.level,
      e.x, e.y, e.z, e.destX, e.destY, e.destZ, e.vx, e.vy, e.vz, e.heading, e.moveTypeMask, e.glideFlag
    );
    out += buf;
    AppendJsonStr(out, e.name);
    AppendEntityAppearanceJson(out, e.appearance);
    AppendVisibleItemsJson(out, e.visibleItems);
    out.push_back('}');
  }
  out.push_back(']');
  g_worldEntitiesLazyJson = std::move(out);
  return g_worldEntitiesLazyJson.c_str();
}

} // namespace aion_wasm
