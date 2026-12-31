# NikoAPI v0.2.0 主题素材与分发说明

## 使用范围

本版依据用户提供的《NikoAPI v0.2.0 · 第七版方案复审》离线 HTML 和复审意见制作，沿用了其中的插画、品牌头像和图标。插件只使用内嵌的本地美术，不在显示页面时请求主站、CDN 或生图服务来加载素材。示例账号、示例价格与原型计时器不是美术资源，不随主题导入。

发布者已确认可将本版主题插画、站点头像、品牌图标及相关截图随 `dsh-nikoapi` v0.2.0 的源码和安装包公开发布至 GitHub 与 npm。本清单记录素材来源，不代替授权书，也不授予单独提取或另作他用的权利。插件源码的 MIT 许可**不自动覆盖**主站图像、角色、商标、头像或第三方图标。再分发或另作他用前，请核对相应的权利和义务。构建产物 `client.js` 中也包含内嵌素材；替换素材时请重新构建并同步检查截图。

## 主站伊蕾娜主题

用户提供的原型构建脚本从 `new-api/web/src/assets/elaina/` 读取素材。本版逐项对内嵌数据解码并与 [Tangxinyan0904/new-api 源目录快照](https://github.com/Tangxinyan0904/new-api/tree/379b3c8/web/src/assets/elaina) 比对 SHA-256。下表 11 份文件均与该快照字节相同，插件仅在显示时按画幅裁切、叠加渐变或调整透明度；同一纹样重复出现时只列一次。

| 主站文件 | 插件中用途 | SHA-256 |
| --- | --- | --- |
| `elaina.webp` | `art.js` · `dayart`，总览日景 | `05dc11bd07ab69db42d7c464a9dac951dd3ad319f8b573e99e264d3728a0c9dd` |
| `elaina-night.webp` | `art.js` · `nightart`，总览夜景 | `9b4b0432d4d60fe70d0dc5c9e46e185a2d0d91203a2fc558b8a21a2fe2b7ed2f` |
| `atelier.webp` | `art.js` · `studio`，魔法工坊日景 | `d30abb933654f10eb0ed96b34844cadcac7f9a5600d415a956fe1204314c6af7` |
| `atelier-night.webp` | `art.js` · `studioN`，魔法工坊夜景 | `c1d36a20cfed37af42732a00d6db9e3349bfc934f6b577ac3c0ae5c808de0b76` |
| `compass.svg` | `art.js` · `stamp`，罗盘 | `a7c80ab66a409c01a092f067e4a34a2a36f692e774554e37d8aede060657fc48` |
| `mark.svg` | `art.js` · `emblem`、`base.css` · `.stats5`，星纹分隔线 | `64e46e56fdc900a991422f34b09c90d822437ef1a0ba044c14e793c0578bba23` |
| `paper.webp` | `base.css` · `--paper`，纸张纹理 | `1d10294584d3b44b9bb52fc12a981b16ac8cbf918c2b84010ca4fe4914c0ca92` |
| `sky.webp` | `base.css` · `--land5`，日景远山 | `f1d9fde9791cad7ee6fda5e8e18fc383012e0482441608e48c974d7fe967481c` |
| `sky-night.webp` | `base.css` · `--land5`，夜景远山 | `bcc1aaf53aac3ff03332c403f84114a9a7ef1e5c903537065b18347b82437087` |
| `broom.webp` | `base.css` · `.flight5`，扫帚立绘 | `59c5626c0bfbcaf1c11b66d1cbc584eee88e875d28ee357cc721c92f499f0fe8` |
| `astro.svg` | `base.css` · `.monitor5`，星空底纹 | `34d60a0b234ef3a7b2a4be86551e0f361a4adc6889e31b91b11a50656a6bca9f` |

上游 `new-api`（QuantumNous）项目根目录采用 [GNU Affero General Public License v3.0](https://github.com/Tangxinyan0904/new-api/blob/379b3c8/LICENSE)，参见其 [README](https://github.com/Tangxinyan0904/new-api/blob/379b3c8/README.md) 和 [第三方许可说明](https://github.com/Tangxinyan0904/new-api/blob/379b3c8/THIRD-PARTY-LICENSES.md)。未在该素材目录找到单独的美术许可，也未查到足以确认角色形象、商标及全部原画再分发权的独立证明。公开可读、文件哈希相同和通过视觉评审均不等于取得上述权利。若依上游许可分发，须另核适用范围、对应源码提供、版权声明、修改说明及随附许可文本等义务；若另获授权，按授权范围使用并保存证明。

## 头像、插件图标与旧版资料

- 侧边栏头像：原型构建记录的取图地址是 [NikoAPI 主站头像](https://nikoapi.xyz/nikoapi.png)。本版沿用复审原型的 `logo.webp`，而非从网络动态读取。`art.js` 和 `ui/register.js` 的内嵌 WebP 与其哈希一致：`202e75e6165eb26475d37692b0a5cc3ff02204958ef3797e01934eed100b25a4`。此为原型 WebP 的哈希，不是远程 PNG 的哈希；没有据此推定品牌授权。
- 包根 `icon.svg` 是供插件管理器小尺寸显示的本地矢量版本，采用简单几何形状和路径，不外链主站头像。它与侧栏头像是两个不同的文件；用于公开标识前同样须核对品牌和角色授权。
- `images/key_permissions.png`、`images/qrcode_main.jpg`、`images/qrcode_notify.jpg` 沿用 [dsh-nikoapi v0.1.8](https://github.com/SnowNight777/dsh-nikoapi/tree/v0.1.8/images)，逐文件与旧版比对相同。
- `images/readme/` 中的界面配图取自 v0.2.0 的匿名或隔离测试画面，包含裁切与操作标注；两张群码由旧版图片裁切，保留原二维码图案。中英文分时图按公开价格观测点绘制，不是个人账单。
- 字体由操作系统解析；未打包字体。渠道时间条及价格曲线由代码根据接口数据绘制，不使用原型中的演示数值或图表截图。

## 功能图标

`art.js` 中用于按钮、导航、状态、筛选和图表的 93 个图标来自原型内嵌的 [lucide-static 0.468.0 SVG sprite](https://cdn.jsdelivr.net/npm/lucide-static@0.468.0/sprite.svg)。名称见 `NK_ICON_NAMES`，矢量节点转换为 React 元素，颜色和描边随主题设置。原发行版的 [ISC 许可](https://cdn.jsdelivr.net/npm/lucide-static@0.468.0/LICENSE) 原文如下，并在 `art.js` 顶部保留以随客户端构建携带。复制或再分发图标时须保留版权与许可声明。

```text
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```
