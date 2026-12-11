# 翁法罗斯日历生成器 | Amphoreus Calendar Generator

基于《崩坏：星穹铁道》2026 年翁法罗斯日历制作的离线同人日历编辑与生成工具，提供中英文首页及十二个月的可编辑模板，支持自定义排版、素材替换和批量导出。  
An offline calendar editor and generator based on the 2026 Amphoreus calendar from *Honkai: Star Rail*. It provides editable Chinese and English templates for the cover and all twelve months, with support for custom layouts, asset replacement, and batch export.

## 启动 Getting Started

完整解压项目，双击 `Start-Calendar.bat`，自动读取 Windows 系统字体并打开编辑器。也可直接在任意浏览器中打开 `index.html`。  
Extract the entire project and double-click `Start-Calendar.bat` to automatically load Windows system fonts and open the editor. Alternatively, open `index.html` directly in a browser.

## 日历设置 Calendar Settings

- 选择模板语言、年份和页面，日期自动计算，支持闰年。  
  Choose the template language, year, and page. Dates are calculated automatically, with support for leap years.
- 设置一周从星期日或星期一开始，独立选择中文、英文或自定义星期标签。  
  Set the first day of the week to Sunday or Monday, and independently choose Chinese, English, or custom weekday labels.
- 通过「全年缩略图」浏览并切换各月页面。  
  Browse and switch between monthly pages using “Full-Year Thumbnails.”

## 编辑日历 Editing the Calendar

- 选择「仅本页」或「全年通用」设置编辑范围，单页设置优先于全年通用设置。  
  Select “This Page Only” or “Apply to Full Year” to set the editing scope. Page-specific settings take precedence over full-year settings.
- 在左侧选择图层，在右侧调整文字、字体、字号、字重、颜色、字距、行距、位置、尺寸、旋转角度及透明度。  
  Select a layer on the left and adjust its text, font, font size, font weight, color, letter spacing, line spacing, position, dimensions, rotation angle, and opacity on the right.
- 解锁图层后可直接在预览中拖动，支持显示、隐藏、复制、删除、排序和恢复图层。  
  Unlock layers to drag them directly in the preview. Layers can be shown, hidden, duplicated, deleted, reordered, and restored.
- 点击「＋」新建文字、图像、矩形、椭圆或线条，支持导入自定义图像及字体。默认使用 Noto Serif SC 和 HarmonyOS Sans SC。  
  Click “＋” to add text, images, rectangles, ellipses, or lines. Custom images and fonts can also be imported. The default fonts are Noto Serif SC and HarmonyOS Sans SC.
- 在「日期与标注」图层设置周末样式及指定日期高亮；在画布设置中调整背景与尺寸。  
  Use the “Dates & Annotations” layer to customize weekend styles and highlight specific dates. Adjust the background and dimensions in the canvas settings.
- 使用顶部「恢复」菜单恢复单页、当前语言或整个项目的原始设置。  
  Use the “Restore” menu at the top to restore the original settings for the current page, the current language, or the entire project.

**快捷键：** Ctrl+Z 撤销，Ctrl+Shift+Z 或 Ctrl+Y 重做。  
**Keyboard shortcuts:** Ctrl+Z to undo; Ctrl+Shift+Z or Ctrl+Y to redo.

## 保存与导出 Saving and Exporting

编辑进度自动保存在当前浏览器中。点击「保存模板」导出 JSON 配置文件，使用「导入模板」继续编辑，配置文件包含自行导入的图片及字体。  
Editing progress is automatically saved in the current browser. Click “Save Template” to export a JSON configuration file, and use “Import Template” to resume editing. The configuration file includes any custom images and fonts you have imported.

点击「导出」，选择当前页、指定月份或全年 ZIP，设置 PNG、JPG 或 SVG 格式、输出分辨率及文件名。默认分辨率为 1125 × 2436 px，支持自定义尺寸及比例锁定；PNG 和 SVG 支持透明背景。  
Click “Export” to export the current page, selected months, or the entire year as a ZIP archive. Choose PNG, JPG, or SVG, and configure the output resolution and filename. The default resolution is 1125 × 2436 px, with support for custom dimensions and aspect ratio locking. PNG and SVG support transparent backgrounds.

文件命名规则支持 `{year}`（年份）、`{mm}`（两位月份）、`{month}`（月份）、`{lang}`（语言）、`{title}`（原稿标题）及 `{page}`（页面类型）。  
Filename patterns support `{year}` (year), `{mm}` (two-digit month), `{month}` (month), `{lang}` (language), `{title}` (original artwork title), and `{page}` (page type).

## 素材来源与版权 Asset Sources and Copyright

本项目使用的角色插画、背景、徽记、纹饰及其提取、修复后的美术素材均源自《崩坏：星穹铁道》官方发布的 2026 年翁法罗斯日历（中英文版），相关美术素材版权归 miHoYo、COGNOSPHERE 及原权利人所有。  
本项目 `main` 分支下 `fonts` 文件夹中所含的 HarmonyOS Sans SC 相关字体文件的版权归 Huawei Device Co., Ltd. 所有，本项目仅作随软件的非盈利性原件再分发。  
The character illustrations, backgrounds, emblems, decorative motifs, and art assets extracted or restored from them used in this project are sourced from the official 2026 Amphoreus calendar (Chinese and English editions) released for *Honkai: Star Rail*. Copyright in these art assets belongs to miHoYo, COGNOSPHERE, and the original rights holders.  
The HarmonyOS Sans SC font files contained in the `fonts` directory of this project's `main` branch are copyrighted by Huawei Device Co., Ltd. They are redistributed solely as part of the software for non-commercial purposes.

GPT-6.2参与了本项目的主要Vibe coding开发工作。
