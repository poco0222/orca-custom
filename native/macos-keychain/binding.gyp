{
  "targets": [
    {
      "target_name": "orca_keychain",
      "sources": ["keychain.cc"],
      "defines": ["NAPI_VERSION=8"],
      "xcode_settings": {
        "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
        "CLANG_CXX_LANGUAGE_STANDARD": "c++17",
        "MACOSX_DEPLOYMENT_TARGET": "11.0",
        "OTHER_LDFLAGS": ["-framework CoreFoundation", "-framework Security"]
      }
    }
  ]
}
