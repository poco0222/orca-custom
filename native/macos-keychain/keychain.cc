#define __STDC_WANT_LIB_EXT1__ 1
#include <node_api.h>
#include <CommonCrypto/CommonCrypto.h>
#include <CoreFoundation/CoreFoundation.h>
#include <Security/Security.h>
#include <algorithm>
#include <array>
#include <cstring>
#include <dlfcn.h>
#include <memory>
#include <mutex>
#include <string>
#include <string_view>
#include <thread>
#include <vector>

namespace {
using Bytes = std::vector<unsigned char>;
struct Key {
  std::array<unsigned char,16> data{};
  ~Key() { memset_s(data.data(), data.size(), 0, data.size()); }
};
struct Clear : Bytes {
  using Bytes::Bytes;
  ~Clear() { if (!empty()) memset_s(data(),size(),0,size()); }
};
struct State {
  std::mutex gate;
  const char* phase = "idle";
  bool closed = false;
  std::unique_ptr<Key> active;
};
using OwnerRef = std::shared_ptr<State>;

bool derive(Key& key, const unsigned char* bytes, size_t count) {
  return count && CCKeyDerivationPBKDF(kCCPBKDF2, reinterpret_cast<const char*>(bytes),
    count, reinterpret_cast<const unsigned char*>("saltysalt"), 9, kCCPRFHmacAlgSHA1,
    1003, key.data.data(), key.data.size()) == kCCSuccess;
}
// Legacy login keychain items can ignore per-query UI policy. Only used during
// single-flight background startup, before any other secrets work is allowed.
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
class InteractionGuard {
  bool& restored;
  bool changed = false;
public:
  explicit InteractionGuard(bool& ok) : restored(ok) {}
  bool disable() {
    Boolean allowed;
    if (SecKeychainGetUserInteractionAllowed(&allowed) != errSecSuccess) return false;
    if (!allowed) return true;
    changed = SecKeychainSetUserInteractionAllowed(false) == errSecSuccess;
    return changed;
  }
  ~InteractionGuard() {
    if (changed) restored = SecKeychainSetUserInteractionAllowed(true) == errSecSuccess;
  }
};

const char* readOnce(Key& key, bool interactive) {
  const void* names[] = {kSecClass,kSecAttrService,kSecAttrAccount,kSecMatchLimit,kSecReturnData,
                         kSecUseAuthenticationUI};
  const void* values[] = {kSecClassGenericPassword,CFSTR("orca Safe Storage"),CFSTR("orca Key"),
                          kSecMatchLimitOne,kCFBooleanTrue,kSecUseAuthenticationUIFail};
  auto query = CFDictionaryCreate(nullptr,names,values,interactive ? 5 : 6,&kCFTypeDictionaryKeyCallBacks,
                                  &kCFTypeDictionaryValueCallBacks);
  if (!query) return "failed";
  CFTypeRef result = nullptr;
  OSStatus status = errSecInternalComponent;
  bool restored = true;
  {
    InteractionGuard guard(restored);
    if (interactive || guard.disable()) status = SecItemCopyMatching(query,&result);
  }
  CFRelease(query);
  if (!restored) status = errSecInternalComponent;
  const char* error = "failed";
  if (status == errSecUserCanceled || status == errSecAuthFailed) error = "denied";
  if (status == errSecInteractionNotAllowed) error = "locked";
  if (status == errSecItemNotFound) error = "missing";
  if (status == errSecSuccess && result && CFGetTypeID(result) == CFDataGetTypeID()) {
    auto data = static_cast<CFDataRef>(result);
    if (derive(key,CFDataGetBytePtr(data),CFDataGetLength(data))) error = nullptr;
  }
  if (result) CFRelease(result);
  return error;
}
#pragma clang diagnostic pop
bool framed(const unsigned char* p,size_t n) {
  return n >= 19 && (n-3)%16 == 0 && !memcmp(p,"v10",3);
}
bool transform(const Key& key, bool encrypt, const unsigned char* p, size_t n,
               Bytes& out,size_t& used) {
  used = 0;
  if (!n) return true;
  if (!encrypt) {
    if (!framed(p,n)) return false;
    p += 3;
    n -= 3;
  }
  const size_t offset = encrypt ? 3 : 0;
  out.resize(n+16+offset);
  if (encrypt) memcpy(out.data(),"v10",3);
  if (CCCrypt(encrypt ? kCCEncrypt : kCCDecrypt,kCCAlgorithmAES,kCCOptionPKCS7Padding,
              key.data.data(),16,"                ",p,n,out.data()+offset,n+16,&used)
      != kCCSuccess) return false;
  used += offset;
  return true;
}
// ECMAScript WhiteSpace and LineTerminator, matched as complete UTF-8 sequences.
bool validSeal(const Clear& plain, size_t used) {
  if (used < 64) return false;
  std::string_view text(reinterpret_cast<const char*>(plain.data()),used);
  static constexpr std::string_view spaces[] = {
    " ", "\t", "\n", "\v", "\f", "\r", u8"\u00a0", u8"\u1680",
    u8"\u2000", u8"\u2001", u8"\u2002", u8"\u2003", u8"\u2004", u8"\u2005",
    u8"\u2006", u8"\u2007", u8"\u2008", u8"\u2009", u8"\u200a",
    u8"\u2028", u8"\u2029", u8"\u202f", u8"\u205f", u8"\u3000", u8"\ufeff"
  };
  while (text.size() > 64) {
    const size_t before = text.size();
    for (auto ws : spaces) {
      if (text.substr(0,ws.size()) == ws) text.remove_prefix(ws.size());
      if (text.size() >= ws.size() && text.substr(text.size()-ws.size()) == ws)
        text.remove_suffix(ws.size());
    }
    if (text.size() == before) return false;
  }
  return text.size() == 64 && std::all_of(text.begin(),text.end(),[](char c) {
    return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
  });
}
void unlock(OwnerRef s,Bytes sealed,bool interactive) {
  std::unique_ptr<Key> candidate;
  const char* error = "failed";
  try {
    candidate = std::make_unique<Key>();
    error = readOnce(*candidate,interactive);
    if (!error) {
      Clear plain;
      size_t used;
      if (!transform(*candidate,false,sealed.data(),sealed.size(),plain,used) ||
          !validSeal(plain,used)) error = "invalid-seal";
    }
  } catch (...) { error = "failed"; }
  std::lock_guard lock(s->gate);
  if (s->closed) return;
  if (!error) s->active = std::move(candidate);
  s->phase = error ? error : "ready";
}

napi_value fail(napi_env env,const char* code) {
  napi_throw_error(env,code,code);
  return nullptr;
}
napi_value stringValue(napi_env env,const char* str,size_t n = NAPI_AUTO_LENGTH) {
  napi_value v;
  return napi_create_string_utf8(env,str,n,&v) == napi_ok ? v : fail(env,"string");
}
enum Op { Begin, Status, Encrypt, Decrypt };
template<Op op> napi_value invoke(napi_env env,napi_callback_info info) try {
  napi_value args[3]{},v;
  size_t argc = 3;
  void* context;
  if (napi_get_cb_info(env,info,&argc,args,nullptr,&context) != napi_ok) return fail(env,"arguments");
  auto s = *static_cast<OwnerRef*>(context);
  std::unique_lock lock(s->gate);
  if (s->closed) return fail(env,"closed");
  if (op == Status) return stringValue(env,s->phase);
  if (op == Begin) {
    if (s->active || !strcmp(s->phase,"pending")) return stringValue(env,s->phase);
    bool interactive;
    if (argc != 2 || napi_get_value_bool(env,args[1],&interactive) != napi_ok)
      return fail(env,"arguments");
    void* ptr;
    size_t n;
    bool buffer;
    if (!argc || napi_is_buffer(env,args[0],&buffer) != napi_ok || !buffer ||
        napi_get_buffer_info(env,args[0],&ptr,&n) != napi_ok || n < 83 ||
        !framed(static_cast<unsigned char*>(ptr),n)) return fail(env,"invalid-seal");
    auto first = static_cast<unsigned char*>(ptr);
    s->phase = "pending";
    try { std::thread(unlock,s,Bytes(first,first+n),interactive).detach(); }
    catch (...) { s->phase = "failed"; }
    return stringValue(env,s->phase);
  }
  if (!s->active) return fail(env,"not-ready");
  if (argc != 1) return fail(env,"arguments");
  Clear input,output;
  size_t n,used;
  void* ptr;
  if (op == Encrypt) {
    if (napi_get_value_string_utf8(env,args[0],nullptr,0,&n) != napi_ok) return fail(env,"string");
    input.resize(n+1);
    ptr = input.data();
    if (napi_get_value_string_utf8(env,args[0],static_cast<char*>(ptr),n+1,&n) != napi_ok)
      return fail(env,"string");
  } else {
    bool buffer;
    if (napi_is_buffer(env,args[0],&buffer) != napi_ok || !buffer ||
        napi_get_buffer_info(env,args[0],&ptr,&n) != napi_ok) return fail(env,"buffer");
  }
  if (!transform(*s->active,op == Encrypt,static_cast<unsigned char*>(ptr),n,output,used))
    return fail(env,"invalid-cipher");
  if (op == Encrypt) {
    auto rc = used ? napi_create_buffer_copy(env,used,output.data(),nullptr,&v)
                   : napi_create_buffer(env,0,nullptr,&v);
    return rc == napi_ok ? v : fail(env,"buffer");
  }
  if (!used) return stringValue(env,"");
  auto valid = CFStringCreateWithBytesNoCopy(nullptr,output.data(),used,kCFStringEncodingUTF8,
                                             false,kCFAllocatorNull);
  if (!valid) return fail(env,"invalid-utf8");
  CFRelease(valid);
  return stringValue(env,reinterpret_cast<char*>(output.data()),used);
} catch (...) { return fail(env,"failed"); }

void cleanup(void* ptr) {
  std::unique_ptr<OwnerRef> owner(static_cast<OwnerRef*>(ptr));
  std::lock_guard lock((*owner)->gate);
  (*owner)->closed = true;
  (*owner)->active.reset();
}
}
// Keep detached code mapped even if its Node worker environment unloads the addon.
NAPI_MODULE_INIT() {
  static const bool pinned = [] {
    Dl_info image{};
    return dladdr(reinterpret_cast<void*>(&cleanup),&image) &&
           dlopen(image.dli_fname,RTLD_LAZY | RTLD_NODELETE | RTLD_NOLOAD);
  }();
  if (!pinned) return fail(env,"pin");
  static std::mutex registration;
  static std::weak_ptr<State> live;
  std::lock_guard lock(registration);
  if (!live.expired()) return fail(env,"already-loaded");
  auto owner = new OwnerRef(std::make_shared<State>());
  live = *owner;
  if (napi_add_env_cleanup_hook(env,cleanup,owner) != napi_ok) {
    delete owner;
    return fail(env,"cleanup");
  }
  for (auto [name,fn] : {std::pair<const char*,napi_callback>{"begin",invoke<Begin>},
                         {"status",invoke<Status>},{"encryptString",invoke<Encrypt>},
                         {"decryptString",invoke<Decrypt>}}) {
    napi_value f;
    if (napi_create_function(env,name,NAPI_AUTO_LENGTH,fn,owner,&f) != napi_ok ||
        napi_set_named_property(env,exports,name,f) != napi_ok) return fail(env,"init");
  }
  return exports;
}
