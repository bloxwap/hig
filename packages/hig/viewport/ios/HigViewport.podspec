require 'json'
require 'pathname'

package = JSON.parse(File.read(File.expand_path('../../package.json', __dir__)))

Pod::Spec.new do |s|
  s.name             = 'HigViewport'
  s.version          = package['version']
  s.summary          = 'Bloxwap HIG Rust wgpu Metal viewport and native Hyperliquid feed'
  s.description      = 'Expo module hosting a 120 Hz Display P3 Metal CAMetalLayer viewport and bloxwap-hyperliquid market-data engine.'
  s.license          = 'MIT'
  s.author           = 'Bloxwap'
  s.homepage         = 'https://bloxwap.com'
  s.platforms        = {
    :ios => '17.0'
  }
  s.swift_version    = '5.9'
  s.source           = { git: 'https://github.com/bloxwap/hig.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Metal', 'QuartzCore', 'CoreText', 'CoreGraphics', 'Network', 'Security'

  s.source_files = '**/*.{h,c,m,swift}'

  podspec_dir = __dir__
  rust_include_rel = '../../rust/hig-gpu/include'
  rust_include_abs = File.expand_path(rust_include_rel, podspec_dir)
  has_rust_header  = File.exist?(File.join(rust_include_abs, 'hig_viewport.h'))

  # Search local prebuilt/ first, then companion @bloxwap/hig-native-bin package, then fetch pinned
  # GitHub Release asset described by viewport/prebuilt-manifest.json (cached & SHA-256 verified).
  local_prebuilt = File.join(podspec_dir, 'prebuilt')
  bin_pkg_prebuilt = File.expand_path('../../../../@bloxwap/hig-native-bin/ios', podspec_dir)
  has_prebuilt_pair = lambda do |root|
    File.exist?(File.join(root, 'aarch64-apple-ios', 'libhig_gpu.a')) &&
      File.exist?(File.join(root, 'aarch64-apple-ios-sim', 'libhig_gpu.a'))
  end

  if !has_prebuilt_pair.call(local_prebuilt) && !has_prebuilt_pair.call(bin_pkg_prebuilt)
    ensure_script = File.expand_path('../ensure-prebuilt.mjs', podspec_dir)
    manifest_file = File.expand_path('../prebuilt-manifest.json', podspec_dir)
    if File.exist?(ensure_script) && (File.exist?(manifest_file) || ENV['HIG_VIEWPORT_PREBUILT_DIR'])
      node_bin = ENV['NODE_BINARY'].to_s.strip
      node_bin = `command -v node`.strip if node_bin.empty?
      node_bin = '/opt/homebrew/bin/node' if node_bin.empty? && File.executable?('/opt/homebrew/bin/node')
      node_bin = '/usr/local/bin/node' if node_bin.empty? && File.executable?('/usr/local/bin/node')
      unless node_bin.empty?
        ok = system(node_bin, ensure_script, '--platform', 'ios')
        raise '[HigViewport] Failed to fetch/verify prebuilt iOS staticlibs (set HIG_VIEWPORT_SKIP_DOWNLOAD=1 to build without Rust)' unless ok
      end
    end
  end

  prebuilt_root = [local_prebuilt, bin_pkg_prebuilt].find(&has_prebuilt_pair)

  xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  if prebuilt_root && has_rust_header
    rel_root = Pathname.new(prebuilt_root).relative_path_from(Pathname.new(podspec_dir)).to_s
    if prebuilt_root == local_prebuilt
      s.preserve_paths = [
        'prebuilt/aarch64-apple-ios/libhig_gpu.a',
        'prebuilt/aarch64-apple-ios-sim/libhig_gpu.a'
      ]
    end
    xcconfig['GCC_PREPROCESSOR_DEFINITIONS'] = '$(inherited) HIG_VIEWPORT_RUST_LINKED=1'
    xcconfig['OTHER_CFLAGS'] = '$(inherited) -DHIG_VIEWPORT_RUST_LINKED=1'
    xcconfig['HEADER_SEARCH_PATHS'] = "$(inherited) \"$(PODS_TARGET_SRCROOT)/#{rust_include_rel}\""
    xcconfig['LIBRARY_SEARCH_PATHS[sdk=iphoneos*]'] = "$(inherited) \"$(PODS_TARGET_SRCROOT)/#{rel_root}/aarch64-apple-ios\""
    xcconfig['LIBRARY_SEARCH_PATHS[sdk=iphonesimulator*]'] = "$(inherited) \"$(PODS_TARGET_SRCROOT)/#{rel_root}/aarch64-apple-ios-sim\""
    xcconfig['OTHER_LDFLAGS'] = '$(inherited) -lhig_gpu'
    s.user_target_xcconfig = {
      'LIBRARY_SEARCH_PATHS[sdk=iphoneos*]' => "$(inherited) \"#{prebuilt_root}/aarch64-apple-ios\"",
      'LIBRARY_SEARCH_PATHS[sdk=iphonesimulator*]' => "$(inherited) \"#{prebuilt_root}/aarch64-apple-ios-sim\"",
      'OTHER_LDFLAGS' => '$(inherited) -lhig_gpu'
    }
  else
    xcconfig['GCC_PREPROCESSOR_DEFINITIONS'] = '$(inherited) HIG_VIEWPORT_RUST_LINKED=0'
    xcconfig['OTHER_CFLAGS'] = '$(inherited) -DHIG_VIEWPORT_RUST_LINKED=0'
  end

  s.pod_target_xcconfig = xcconfig
end
