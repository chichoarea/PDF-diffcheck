<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/icon-dark.png"><img src=".github/icon.png" width="144" alt=""></picture></p>

<h1 align="center">PDF-diffcheck</h1>

<p align="center">PDF 新旧版本对比工具，支持图纸、合同和报告。<br>无需安装，打开网页即可使用。文件在本地处理，不会上传。</p>

<p align="center"><a href="https://chichoarea.github.io/PDF-diffcheck/"><img src=".github/open-zh.svg" height="40" alt="在线使用"></a></p>

<p align="center">
<a href="README.md">日本語</a>　<a href="README.en.md">English</a>　<b>中文</b>　<a href="LICENSE"><img align="absmiddle" src="https://img.shields.io/badge/license-Apache--2.0-1a63d1" alt="Apache License 2.0"></a>
</p>

![平面图的对比结果：切换到旧版查看门的改动，然后逐项标记](.github/readme-zh.gif)

<p align="center"><sub>未改动的内容显示为浅灰色。变更标为黄色，新增标为绿色，删除标为红色，改动前的文字用红字写在旁边。</sub></p>

想快速知道新版改了哪些地方，所以做了这个工具。

## 图纸对比

<table>
<tr>
<td width="50%" valign="top"><img src=".github/readme-zh-door.png" alt="新旧两版中开启方向相反的门"><br><b>门的开启方向</b><br>图中有 16 条线段发生了变化，清单中合并为一项。左侧为旧版，右侧为新版。</td>
<td width="50%" valign="top"><img src=".github/readme-zh-table.png" alt="C2 的数量由 5 改为 6 的门窗表"><br><b>门窗表中的数量</b><br>C2 的数量由 5 改为 6。本工具会逐个单元格对比表格内容。</td>
</tr>
<tr></tr>
<tr>
<td valign="top"><img src=".github/readme-zh-note.png" alt="保温层厚度由 80mm 改为 100mm、新增第 4 条的说明"><br><b>说明文字的改动</b><br>第 2 条的保温层厚度由 80mm 改为 100mm，第 4 条为新增内容。</td>
<td valign="top"><img src=".github/readme-zh-list.png" alt="列出改动内容和位置的清单"><br><b>改动位置</b><br>每项改动都会注明位置，例如轴线编号、表格名称或说明的序号。</td>
</tr>
</table>

两版图纸的图形位置或比例不同时，会先自动对齐再对比。即使新版中间插入了几页，也能自动找到对应的页面。

对比图纸时，每处改动都会写出所在图纸的图号和图名。没有标题栏的成册资料，会写出纸面上印的页码。两者都读不出来时，只显示是 PDF 的第几页。

在我的 Mac 上，对比一套标准图集的新旧两版（每版约 175 页）需要 20 秒左右。

## 合同、报告对比

合同里加了一句话，后面的文字就会跟着换行，甚至挪到下一页。本工具会对比全文，只是换了行或换了页的文字不算改动。

![付款期限由 30 天改为 60 天的合同对比结果](.github/readme-zh-document.png)

<p align="center"><sub>付款期限由 30 天改为 60 天，红色三角标出的位置删除了一句话。</sub></p>

## 起草变更说明（可选）

点击对比结果页顶部的“起草说明”，可以为每处改动写出“变更事项”“变更前”“变更后”。写好的内容可以在页面上修改，也会导出到 CSV。

![起草变更说明：工具先写出 7 项，填写 AI 服务后再由 AI 写出其余 4 项](.github/readme-zh-draft.gif)

<p align="center"><sub>这张平面图有 11 处改动。工具写了其中 7 处的说明，其余 4 处由 Claude Sonnet 5.6 写成，用时约 7 秒，费用约 0.02 美元。</sub></p>

### 由工具写

图纸上文字和数值的修改、位置的移动，以及图例中有说明的符号，都可以由工具写。点击“起草说明”，再点击“由工具起草”下方的按钮即可。不需要 API 密钥，不发送任何内容，也不收费。

### 由 AI 写

图例中没有的线条，工具能找出哪里变了，但不知道画的是什么。例如清单中的“变更线段 16 条”，其实是门的开启方向反了。这类改动可以交给 AI，由它对照新旧两版的图像来写。合同和报告的改动说明全部由 AI 写。

1. 准备 AI 服务的 API 密钥。Anthropic、OpenAI、Google、OpenRouter、DeepSeek、阿里云、SiliconFlow 和火山引擎的网址可以从列表中选择，其他兼容 OpenAI 接口的服务可以自行填写网址。
2. 点击“起草说明”，填写网址、API 密钥和模型。图纸需要使用能识别图像的模型。
3. 点击“开始”。起草过程中可以继续核对，写好的说明会陆续出现在清单中。

AI 没有把握的说明会标上“待核对”，在清单中以“?”表示。

使用 AI 时，改动处的图像、文字、位置以及图号和图名会发送到你填写的服务，PDF 文件本身不会发送。API 密钥不会保存，关闭页面后就会清除。费用由该服务收取。

### 不同文件的起草示例

**机械零件图**：键槽和圆角的说明由 AI 写，公差的修改由工具写。

![轴支座零件图的变更说明：内孔增加键槽、倒角改为圆角、公差由 P7 改为 H7](.github/readme-zh-part.gif)

**电气平面图**：工具对照图例，写出符号代表的设备。没有使用 AI。

![照明插座平面图的变更说明：筒灯换成应急照明灯、新增插座、删除信息插座](.github/readme-zh-electric.gif)

**构件表**：工具写出改动所在的行和列。没有使用 AI。

![钢结构构件表的变更说明：数量的修改、整行的新增和删除](.github/readme-zh-members.gif)

**合同**：AI 写出条款改了什么。

![施工合同的变更说明：付款期限、变更费用的承担、保修期限](.github/readme-zh-contract.gif)

## 使用方法

1. 打开 [PDF-diffcheck](https://chichoarea.github.io/PDF-diffcheck/)，将新旧两版 PDF 一起拖入页面。如果顺序反了，点击 ⇄ 交换。
2. 工具会自动判断是图纸还是文档，然后开始对比。判断不了时，会让你选择按哪一种对比。对比完成后，也可以用页面上方的“图纸”“文档”切换。
3. 在右侧清单中逐项查看改动，按住空格键可显示旧版，按 Ctrl+F（Mac 为 ⌘F）可查找页面上的文字。如果红色和绿色不容易分辨，勾选清单上的“色弱模式”即可换一套配色。
4. 将每一项标记为“没问题”“需处理”或“误报”。
5. 如果要写变更记录，点击“起草说明”，为每一项写出变更前后的内容（见[起草变更说明](#起草变更说明可选)）。
6. 点击“导出”，将清单存为 CSV，用 Excel 打开。写好的说明也在其中。

标记和说明不会自动保存，关闭页面后会丢失。如果还没核对完，请先点击“导出”，保存“确认记录”（JSON 文件）。下次将它和两个 PDF 一起拖入页面，就能接着核对。

## 注意事项

对比结果可能有遗漏，重要内容请人工复核。第一次使用时，建议先用自己清楚改了哪里的文件试一下。

- 仅支持电脑浏览器，窗口宽度至少为 1280 像素。
- 目前只在 Chrome 上测试过。
- 每次只能对比两个 PDF。如果每张图纸是单独的文件，请先将新旧两版分别合并成一个 PDF。
- 合同、报告只对比文字，不检测图片和格式的改动。
- 自动判断可能出错。按文档对比时，清单上方会有说明；如果还要核对图形和线条，请切换到“图纸”。
- 不支持 OCR。扫描件没有可读取的文字，按图片对比。
- 在没有框线的表格中，同一处改动可能会被列为多项。
- 不支持导出带标注的 PDF。

## 开发

[![test](https://img.shields.io/github/actions/workflow/status/chichoarea/PDF-diffcheck/ci.yml?branch=main&label=test)](https://github.com/chichoarea/PDF-diffcheck/actions/workflows/ci.yml)

需要 Node.js 26。

```bash
npm ci
npm run dev
```

运行 `npm run fixtures` 可生成测试用的 PDF。截图中的图纸和合同也是用这条命令生成的示例，内容均为虚构。

## 许可证

本项目基于 [Apache License 2.0](LICENSE) 开源，可免费商用。

发布修改版或集成了本项目的产品时，请保留 [NOTICE](NOTICE) 中的名称和网址。写文章介绍本项目时，也欢迎附上仓库链接。

第三方库的许可证见 [THIRD-PARTY-LICENSES.txt](https://chichoarea.github.io/PDF-diffcheck/THIRD-PARTY-LICENSES.txt)。

## 友情链接

- [LINUX DO](https://linux.do)：开源社区
