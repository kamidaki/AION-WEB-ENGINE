// engine/src/data/AionXmlHtmlStream.cpp
// Clean-room NCSOFT 0x81 encrypted dialog HTML stream decoder (CrySystem.dll offset 0xed3d8).
#include "AionXmlInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cctype>
#include <cstring>

namespace aion_wasm {
using namespace xml_detail;

static bool DecryptDialogHtml0x81Stream(const uint8_t* data, size_t len, uint32_t ecx0, uint32_t edi0, std::vector<uint8_t>& outPlain) {
  if (!data || len < 4 || data[0] != 0x81u) return false;
  if (static_cast<uint8_t>(data[1] ^ (ecx0 & 0xFFu)) != 0x81u) return false;
  outPlain.resize(len - 2);
  uint32_t ecx = ecx0;
  uint32_t edi = edi0;
  for (size_t k = 0; k < outPlain.size(); ++k) {
    ecx = ((ecx + 0x1Du) & 0xFFFFFFFFu) ^ edi;
    edi = (edi + 3u) & 0xFFFFFFFFu;
    outPlain[k] = static_cast<uint8_t>(data[k + 2] ^ (ecx & 0xFFu));
  }
  return true;
}

static void SeedDialogKeyFromFileStem(const std::string& stem, uint32_t& outEcx0, uint32_t& outEdi0) {
  uint32_t acc = 0;
  uint32_t edi = 0;
  for (size_t i = 0; i < stem.size(); ++i) {
    const uint32_t c = static_cast<uint32_t>(static_cast<int32_t>(static_cast<int8_t>(stem[i])) & 0x0F) + static_cast<uint32_t>(i);
    acc += c;
    edi ^= c;
  }
  outEcx0 = (acc + 0x1Du) ^ edi;
  outEdi0 = edi + 3u;
}

static bool XmlDecodeDialogHtmlBytesWithHint(const uint8_t* data, size_t len, const char* virtualPath) {
  g_decodedDialogHtml.clear();
  if (!data || len < 4) return false;

  if (data[0] != 0x81u) {
    g_decodedDialogHtml = DecodePlainXmlToUtf8(data, len);
  } else {
    // Clean-room implementation matching CrySystem.dll (0x81 header stream cipher):
    // Step 0: data[1] ^ (ecx0 & 0xFF) == 0x81; Step k: ecx = (ecx + 0x1D) ^ edi; edi += 3; plain[k] = data[k+2] ^ (ecx & 0xFF).
    std::vector<uint8_t> plainBytes;
    bool decrypted = false;

    if (virtualPath && *virtualPath) {
      std::string vp(virtualPath);
      const size_t slash = vp.find_last_of("/\\");
      std::string base = (slash == std::string::npos) ? vp : vp.substr(slash + 1);
      const size_t dot = base.find_last_of('.');
      std::string stem = (dot == std::string::npos) ? base : base.substr(0, dot);
      for (int pass = 0; pass < 3 && !decrypted; ++pass) {
        std::string cand = stem;
        if (pass == 1) {
          for (char& ch : cand) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        } else if (pass == 2) {
          for (char& ch : cand) ch = static_cast<char>(std::toupper(static_cast<unsigned char>(ch)));
        }
        uint32_t ecx0 = 0, edi0 = 0;
        SeedDialogKeyFromFileStem(cand, ecx0, edi0);
        if (DecryptDialogHtml0x81Stream(data, len, ecx0, edi0, plainBytes)) {
          decrypted = true;
        }
      }
    }

    if (!decrypted && len >= 6) {
      // Filename-agnostic recovery: cl0 = data[1] ^ 0x81 is known; solve the unique 8-bit state edi0 in [0..255]
      // by checking UTF-16LE BOM (FF FE) and opening XML bracket/printable tag bytes.
      const uint32_t cl0 = static_cast<uint32_t>(data[1] ^ 0x81u);
      int bestEdi = -1;
      int bestScore = -1000000;
      for (uint32_t ediCand = 0; ediCand < 256u; ++ediCand) {
        uint32_t ecx = cl0;
        uint32_t edi = ediCand;
        auto nextByte = [&](size_t idx) -> uint8_t {
          ecx = ((ecx + 0x1Du) & 0xFFu) ^ edi;
          edi = (edi + 3u) & 0xFFu;
          return static_cast<uint8_t>(data[idx] ^ ecx);
        };
        const uint8_t b0 = nextByte(2);
        const uint8_t b1 = nextByte(3);
        const uint8_t b2 = nextByte(4);
        const uint8_t b3 = nextByte(5);
        int score = 0;
        if (b0 == 0xFFu && b1 == 0xFEu && b3 == 0x00u) {
          score += 500;
          if (b2 == '<') score += 500;
          else if (b2 >= 0x20u && b2 < 0x7Fu) score += 100;
        } else if (b0 == '<' && (b1 == '?' || b1 == 'H' || b1 == 'h')) {
          score += 300;
        }
        if (score > 0 && len >= 16) {
          for (size_t k = 6; k < std::min<size_t>(len, 48u); ++k) {
            const uint8_t bk = nextByte(k);
            if ((k & 1u) != 0u && b0 == 0xFFu) {
              if (bk == 0x00u) score += 20;
              else score -= 30;
            } else if ((bk >= 'a' && bk <= 'z') || (bk >= 'A' && bk <= 'Z') || (bk >= '0' && bk <= '9') ||
                       bk == ' ' || bk == '<' || bk == '>' || bk == '?' || bk == '=' || bk == '"' || bk == '-' || bk == '/') {
              score += 12;
            }
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestEdi = static_cast<int>(ediCand);
        }
      }
      if (bestEdi >= 0 && bestScore >= 400) {
        decrypted = DecryptDialogHtml0x81Stream(data, len, cl0, static_cast<uint32_t>(bestEdi), plainBytes);
      }
    }

    if (!decrypted) return false;
    g_decodedDialogHtml = DecodePlainXmlToUtf8(plainBytes.data(), plainBytes.size());
  }

  if (g_decodedDialogHtml.empty()) return false;
  // Also parse clean UTF-8 XML into g_lastJson when valid <HtmlPages>
  BinXmlNode root;
  uint32_t nodes = 0;
  if (ParsePlainXmlBuffer(reinterpret_cast<const uint8_t*>(g_decodedDialogHtml.data()), g_decodedDialogHtml.size(), root, nodes)) {
    g_lastRootTag = root.tag;
    g_lastNodeCount = nodes;
    std::string json;
    SerializeNodeToJson(root, json);
    g_lastJson = std::move(json);
  }
  return true;
}

bool XmlDecodeDialogHtmlBytes(const uint8_t* data, size_t len) {
  return XmlDecodeDialogHtmlBytesWithHint(data, len, nullptr);
}

bool XmlDecodeDialogHtmlFromPak(const char* virtualPath) {
  if (!virtualPath || !*virtualPath) return false;
  std::vector<uint8_t> bytes;
  if (!GetWebCrySystem()->GetWebPak()->ReadEntryBytes(virtualPath, bytes) || bytes.empty()) return false;
  return XmlDecodeDialogHtmlBytesWithHint(bytes.data(), bytes.size(), virtualPath);
}

const char* XmlGetDecodedHtml() { return g_decodedDialogHtml.c_str(); }


} // namespace aion_wasm
