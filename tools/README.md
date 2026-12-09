# 开发与复核

最终网页无需任何额外运行依赖；本目录脚本仅用于重建和验证参考素材。

在 Python 3 环境安装 Pillow、NumPy、SciPy、contourpy、fontTools；在具备 Noto Serif SC、HarmonyOS Sans SC 等相应字体的开发环境运行下列命令。素材重建脚本中的字体度量路径默认采用当前 Linux 开发环境，若在其他系统重新构建，调整相关字体路径即可。

1. python tools/extract_references.py --zh /path/2026日历.zip --en /path/2026日历英.zip --out /path/refs
2. python tools/prepare_assets.py --refs /path/refs --work /path/build
3. python tools/build_layers.py --refs /path/refs --work /path/build
4. python tools/build_fonts.py --fonts-dir /path/fonts
5. 使用 node (Node.js 22+) 及开发依赖 sharp、@napi-rs/canvas 运行 node tools/render_check.cjs /path/generated 和 FEATURES=1 node tools/render_check.cjs /path/generated。
6. node tools/editor_check.cjs 执行编辑器事件绑定和状态转换检查。
7. python tools/compare_reference.py --refs /path/refs --generated /path/generated

retouch_layers.py 能在保留已经提取的图层几何及透明通道的情况下，对改进的局部修复底图进行微调，并重新打包离线 WebP 资源。完整重建时 build_layers.py 已包含最终修复方法，无需重复运行微调脚本。
