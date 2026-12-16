cmake_minimum_required(VERSION 3.22.1)
project(hig_viewport_jni LANGUAGES C CXX)

add_library(hig_viewport_jni SHARED hig_viewport_jni.cpp)

target_include_directories(hig_viewport_jni PRIVATE "${HIG_RUST_INCLUDE_DIR}")

set(RUST_STATIC_LIB "${HIG_PREBUILT_DIR}/${ANDROID_ABI}/libhig_gpu.a")
set(RUST_SHARED_LIB "${HIG_PREBUILT_DIR}/${ANDROID_ABI}/libhig_gpu.so")

if(EXISTS "${RUST_STATIC_LIB}")
  add_library(hig_gpu STATIC IMPORTED)
  set_target_properties(hig_gpu PROPERTIES IMPORTED_LOCATION "${RUST_STATIC_LIB}")
  target_compile_definitions(hig_viewport_jni PRIVATE HIG_VIEWPORT_RUST_LINKED=1)
  target_link_libraries(hig_viewport_jni hig_gpu android log EGL GLESv3 vulkan)
elseif(EXISTS "${RUST_SHARED_LIB}")
  add_library(hig_gpu SHARED IMPORTED)
  set_target_properties(hig_gpu PROPERTIES IMPORTED_LOCATION "${RUST_SHARED_LIB}")
  target_compile_definitions(hig_viewport_jni PRIVATE HIG_VIEWPORT_RUST_LINKED=1)
  target_link_libraries(hig_viewport_jni hig_gpu android log)
else()
  target_compile_definitions(hig_viewport_jni PRIVATE HIG_VIEWPORT_RUST_LINKED=0)
  target_link_libraries(hig_viewport_jni android log)
endif()
