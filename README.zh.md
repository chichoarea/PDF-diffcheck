<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/icon-dark.png"><img src=".github/icon.png" width="144" alt=""></picture></p>

<h1 align="center">PDF-diffcheck</h1>

<p align="center">PDF 新旧版本对比工具，支持图纸、合同和报告。<br>无需安装，打开网页即可使用。文件在本地处理，不会上传。</p>

<p align="center"><a href="https://chichoarea.github.io/PDF-diffcheck/"><img src=".github/open-zh.svg" height="40" alt="在线使用"></a></p>

<p align="center">
<a href="README.md">日本語</a>　<a href="README.en.md">English</a>　<b>中文</b>　<a href="LICENSE"><img align="absmiddle" src="https://img.shields.io/badge/license-Apache--2.0-1a63d1" alt="Apache License 2.0"></a>
</p>

![平面图的对比结果：切换到旧版查看门的改动，然后逐项标记](.github/readme-zh.gif)

<p align="center"><sub>未改动的内容显示为浅灰色，改动处用蓝框标出，改动前的内容显示为红色。</sub></p>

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

对比图纸时，每处改动都会写出所在图纸的图号和图名。没有标题栏的成册资料，会写出纸面上印的页码。读不出来时只显示 PDF 的页数。

在我的 Mac 上，对比一套标准图集的新旧两版（每版约 175 页）需要 20 秒左右。

## 合同、报告对比

合同里加了一句话，后面的文字就会跟着换行，甚至挪到下一页。本工具会对比全文，只是换了行或换了页的文字不算改动。

![付款期限由 30 天改为 60 天的合同对比结果](.github/readme-zh-document.png)

<p align="center"><sub>付款期限由 30 天改为 60 天，红色三角标出的位置删除了一句话。</sub></p>

## 起草变更说明（可选）

点对比结果页顶部的“起草说明”，可以为每处改动起草“变更事项”“变更前”“变更后”。写好的内容可以在页面上修改，也会导出到 CSV。

对图纸来说，文字和数值的修改、位置的移动、同一张图纸的图例里有说明的符号，工具自己就能写，不向外发送任何内容，也不收费。

其余的改动，如果你有 OpenAI、Anthropic、Google 等服务的 API 密钥，可以交给 AI 起草。使用 AI 时，改动处的图像、文字、位置以及图号和图名会发送到你填写的服务，PDF 文件本身不会发送。API 密钥不会保存，关闭页面后就会清除。费用由各服务按你与它的约定收取。

写出来的只是草稿，请务必对照图纸核对。

## 使用方法

1. 打开 [PDF-diffcheck](https://chichoarea.github.io/PDF-diffcheck/)，将新旧两版 PDF 一起拖入页面。如果顺序反了，点击 ⇄ 交换。
2. 工具会自动判断是图纸还是文档，然后开始对比。判断不了时，会让你选择按哪一种对比。对比完成后，也可以用页面上方的“图纸”“文档”切换。
3. 在右侧清单中逐项查看改动，按住空格键可显示旧版。
4. 将每一项标记为“没问题”“需处理”或“误报”。清单可以导出为 CSV，用 Excel 打开。

标记不会自动保存，关闭页面后会丢失。如果还没核对完，请先导出“确认记录”（JSON 文件），下次将它和两个 PDF 一起拖入页面，就能接着核对。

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
