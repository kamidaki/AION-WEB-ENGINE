// engine/src/net/AionNetCrypto.cpp
// Classic 5.0 wire crypto (Blowfish PI S-boxes, XORPass, RSA-1024, GameServer rolling XOR), item blob codec & snapshots.
#include "AionNetInternal.h"
#include "WebSystemPal.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#endif

namespace aion_wasm {
namespace net_detail {

AionBlowfish g_loginBf;
bool g_loginFirstPacket = true;
uint32_t g_loginSessionId = 0;
uint8_t g_rsaModulus[128] = {0};
uint8_t g_loginBlowfishKey[16] = {0};
bool g_loginAuthed = false;
uint32_t g_accountId = 0;
uint32_t g_loginOk = 0;
uint32_t g_playOk1 = 0;
uint32_t g_playOk2 = 0;
uint8_t g_selectedServerId = 1;
uint32_t g_selectedWorldId = 0;
bool g_gameKeyReady = false;
bool g_inGame = false;
uint8_t g_gameServerKey[8] = {0};
uint8_t g_gameClientKey[8] = {0};
std::vector<uint8_t> g_txFrame;
std::vector<uint8_t> g_lastRxPlain;
std::string g_lastEventJson = "{}";
std::string g_statusSummary = "OFFLINE";
CIDGenerator g_worldIdGen;
std::unordered_map<uint32_t, WorldEntityState> g_worldEntities;
std::vector<WasmEntitySnapshot> g_worldSnapshots;
uint32_t g_worldSnapshotSeq = 0;
uint32_t g_worldSpawnSeq = 0;
uint32_t g_netClockFallbackMs = 1;
std::string g_worldEntitiesLazyJson = "[]";
std::string g_entityMetaJsonTmp = "{}";

void AppendJsonStr(std::string& out, const std::string& s) {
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

void AppendUtf8Char(std::string& out, uint32_t cp) {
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

  uint32_t AionBlowfish::ReadLE32(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) |
           (static_cast<uint32_t>(p[2]) << 16) | (static_cast<uint32_t>(p[3]) << 24);
  }

  void AionBlowfish::WriteLE32(uint8_t* p, uint32_t v) {
    p[0] = static_cast<uint8_t>(v & 0xFF);
    p[1] = static_cast<uint8_t>((v >> 8) & 0xFF);
    p[2] = static_cast<uint8_t>((v >> 16) & 0xFF);
    p[3] = static_cast<uint8_t>((v >> 24) & 0xFF);
  }

  uint32_t AionBlowfish::F(uint32_t x) const {
    uint32_t d = x & 0xFFu;
    uint32_t c = (x >> 8) & 0xFFu;
    uint32_t b = (x >> 16) & 0xFFu;
    uint32_t a = (x >> 24) & 0xFFu;
    return ((S[0][a] + S[1][b]) ^ S[2][c]) + S[3][d];
  }

  void AionBlowfish::Cipher(uint8_t* data, size_t len) const {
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

  void AionBlowfish::Decipher(uint8_t* data, size_t len) const {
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

  void AionBlowfish::UpdateKey(const uint8_t* key, size_t keyLen) {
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

void LoginDecXORPass(uint8_t* data, size_t len) {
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

bool LoginVerifyChecksum(const uint8_t* data, size_t len) {
  if ((len & 3) != 0 || len <= 4) return false;
  uint32_t sum = 0;
  for (size_t i = 0; i < len - 4; i += 4) {
    sum ^= AionBlowfish::ReadLE32(data + i);
  }
  uint32_t tail = AionBlowfish::ReadLE32(data + len - 4);
  return sum == tail;
}

void LoginAppendChecksum(uint8_t* data, size_t len) {
  if ((len & 3) != 0 || len <= 4) return;
  uint32_t sum = 0;
  for (size_t i = 0; i < len - 4; i += 4) {
    sum ^= AionBlowfish::ReadLE32(data + i);
  }
  AionBlowfish::WriteLE32(data + len - 4, sum);
}

void UnscrambleRsaModulus(const uint8_t scrambled[128], uint8_t outModulus[128]) {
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

void RsaEncrypt65537BE(const uint8_t plain[128], const uint8_t modBE[128], uint8_t cipherBE[128]) {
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

uint32_t GetNetTimeMs() {
#ifdef __EMSCRIPTEN__
  return static_cast<uint32_t>(emscripten_get_now());
#else
  return ++g_netClockFallbackMs;
#endif
}

std::string EncodeBase64Bytes(const uint8_t* data, size_t len) {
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

uint16_t EncodeClientOp(uint16_t op) {
  return static_cast<uint16_t>(((op + 0xC4u) & 0xFFFFu) ^ 0x36u);
}

uint16_t DecodeServerOp(uint16_t wireOp) {
  return static_cast<uint16_t>(((wireOp ^ 0xD4u) - 0xC4u) & 0xFFFFu);
}

void IncrementGameKey(uint8_t key[8], size_t size) {
  uint64_t val = 0;
  for (int i = 0; i < 8; ++i) val |= static_cast<uint64_t>(key[i]) << (i * 8);
  val += size;
  for (int i = 0; i < 8; ++i) key[i] = static_cast<uint8_t>((val >> (i * 8)) & 0xFFu);
}

bool ValidateGameServerHeader(const uint8_t* body, size_t len) {
  if (len < 5 || body[2] != GAME_STATIC_SERVER_BYTE) return false;
  uint16_t op = static_cast<uint16_t>(body[0]) | (static_cast<uint16_t>(body[1]) << 8);
  uint16_t inv = static_cast<uint16_t>(body[3]) | (static_cast<uint16_t>(body[4]) << 8);
  return op == static_cast<uint16_t>(~inv);
}

void AppendVisibleItemsJson(std::string& out, const std::vector<EquippedVisualItem>& items) {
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

void ReadEquippedItemsBlock(ByteReader& r, std::vector<EquippedVisualItem>& outItems) {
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

void AppendEntityAppearanceJson(std::string& out, const EntityAppearance& a) {
  if (!a.present) return;
  char buf[192];
  std::snprintf(
    buf, sizeof(buf),
    ",\"appearance\":{\"skinRGB\":%u,\"hairRGB\":%u,\"eyeRGB\":%u,\"lipRGB\":%u,\"face\":%u,\"hair\":%u,\"height\":%.4f}",
    a.skinRGB, a.hairRGB, a.eyeRGB, a.lipRGB, a.face, a.hair, a.height
  );
  out += buf;
}

uint16_t DecodeNegCount16(uint16_t rawVal) {
  return (rawVal >= 0x8000u) ? static_cast<uint16_t>(0x10000u - rawVal) : rawVal;
}

void ParseItemInfoBlob(ByteReader& r, DecodedItemBlobInfo& out) {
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

void AppendDecodedItemJson(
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

void FillSnapshotFromEntity(const WorldEntityState& e, WasmEntitySnapshot& snap) {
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

void SyncWorldSnapshotForEntity(WorldEntityState& e, bool spawnMetaChanged) {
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

void RemoveWorldSnapshotByObjId(uint32_t objId) {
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

uint32_t WrapLoginTx(const std::vector<uint8_t>& plainPayload) {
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

uint32_t WrapGameWireTx(uint16_t wireOp, const std::vector<uint8_t>& payload) {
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

uint32_t WrapGameTx(uint16_t op, const std::vector<uint8_t>& payload) {
  return WrapGameWireTx(EncodeClientOp(op), payload);
}

uint32_t WrapChatTx(uint8_t op, const std::vector<uint8_t>& payload) {
  const uint16_t totalLen = static_cast<uint16_t>(3u + payload.size());
  g_txFrame.resize(totalLen);
  g_txFrame[0] = static_cast<uint8_t>(totalLen & 0xFF);
  g_txFrame[1] = static_cast<uint8_t>((totalLen >> 8) & 0xFF);
  g_txFrame[2] = op;
  if (!payload.empty()) std::memcpy(g_txFrame.data() + 3, payload.data(), payload.size());
  return static_cast<uint32_t>(g_txFrame.size());
}


} // namespace net_detail
} // namespace aion_wasm
