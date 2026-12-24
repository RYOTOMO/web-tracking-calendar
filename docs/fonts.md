# 字体方案与自托管资产（Fonts）

> 一句话总结：西文/数字用 **Inter Variable**，中文用 **Noto Sans SC Variable**；两者均为 **SIL OFL 1.1** 许可的可变字体（字重 100–900），经 Fontsource npm 包（npmmirror 镜像）获取并自托管到 `public/fonts/`，运行时**不发起任何外部字体请求**（不使用 Google Fonts / jsDelivr CDN）。

## 0. 速览

| 项目 | 内容 |
|---|---|
| 西文字体 | **Inter Variable** — `@fontsource-variable/inter@5.3.2`，字体内部版本 4.001（Fontsource 标注 Inter v21），上游 `google/fonts` `ofl/inter` / `rsms/inter` |
| 中文字体 | **Noto Sans SC Variable** — `@fontsource-variable/noto-sans-sc@5.3.2`，字体内部版本 2.004-H2（Fontsource 标注 Noto Sans SC v41），上游 `google/fonts` `ofl/notosanssc` |
| 字重 | 两套均为可变字重 **`wght` 100–900**；正文 400（常规）与 UI 粗体 600/700（半粗/粗体，含登录标签）全部是真实字形，不触发浏览器合成加粗（现有 `index.css` 实际用到 500 与 600） |
| 许可 | **SIL Open Font License 1.1（OFL-1.1）**：免费商用、可嵌入、可自托管、可再分发、可子集化/切片 |
| 字体文件 | `public/fonts/`：**103 个 woff2**（Inter 2 个 + Noto Sans SC 101 个）+ **2 个许可证文本**，合计 **4,642,844 B ≈ 4.43 MiB** |
| 首屏实际下载 | 约 **0.74–0.82 MiB**（按页面字符按需命中的分片；即使 101 个 Noto 分片全部命中，也只有 4.50 MB < 8 MB） |
| 样式入口 | `src/fonts.css`（脚本自动生成：103 条 `@font-face` + `:root` 字体变量/字体栈） |
| 同步/更新脚本 | `node scripts/sync-fonts.mjs`（改版本号后重跑即可） |

## 1. 最终 `font-family` 声明（原文）

完整声明（`src/fonts.css` 第 3 节，同时在 `:root` 上设置 `font-family: var(--font-sans)`）：

```css
"Inter Variable",
"Noto Sans SC Variable",
-apple-system,
BlinkMacSystemFont,
"Segoe UI",
"PingFang SC",
"Hiragino Sans GB",
"Microsoft YaHei",
"Noto Sans CJK SC",
"Helvetica Neue",
Arial,
"Apple Color Emoji",
"Segoe UI Emoji",
"Noto Color Emoji",
sans-serif
```

`src/fonts.css` 中的实际写法：

```css
:root {
  --font-sans:
    "Inter Variable",
    "Noto Sans SC Variable",
    -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    "PingFang SC",
    "Hiragino Sans GB",
    "Microsoft YaHei",
    "Noto Sans CJK SC",
    "Helvetica Neue",
    Arial,
    "Apple Color Emoji",
    "Segoe UI Emoji",
    "Noto Color Emoji",
    sans-serif;

  --font-family-sans: var(--font-sans);

  font-family: var(--font-sans);
}
```

## 2. 选型：从成熟方案起步

### 2.1 大厂与知名产品的既有做法

| 产品 / 设计系统 | 字体栈做法 | 对我们的启示 |
|---|---|---|
| **Ant Design 5** | 默认 seed token `fontFamily` 是纯系统字体栈：`-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif, ...emoji`，不加载 Web Font | 零成本、零闪烁，但中文完全交给 `PingFang SC` / 微软雅黑，跨平台观感不一致 |
| **Arco Design** | `@font-family: Inter, -apple-system, BlinkMacSystemFont, PingFang SC, Hiragino Sans GB, noto sans, Microsoft YaHei, Helvetica Neue, Helvetica, Arial, sans-serif;` | **西文 Web Font（Inter）在前 + 中文系统字体在后**，是中文 SaaS 最常见的组合；我们沿用这个顺序，只把中文回退升级为自托管 |
| **TDesign** | `--td-font-family: PingFang SC, Microsoft YaHei, Arial Regular;`（纯系统字体） | 中文 UI 主流偏好「现代中性黑体」；在 macOS/Windows 之外需要一套自托管等价物 |
| **Vercel（Geist）** | 自研 Geist / Geist Mono，OFL-1.1，自托管可变字体 | 验证了「自托管 OFL 品牌向西文字体」的可行性；但 Geist 不含 CJK，中文仍需另配 |
| **Linear** | 界面使用 **Inter Variable**（wght 可变） | 验证了 Inter Variable 在密集 UI、小字号、多字重下的成熟度 |

> 链接：Ant Design `components/theme/themes/seed.ts`（<https://github.com/ant-design/ant-design/blob/master/components/theme/themes/seed.ts>）；Arco Design `components/style/theme/default.less`（<https://github.com/arco-design/arco-design/blob/main/components/style/theme/default.less>）；TDesign `style/web/theme/_font.less`（<https://github.com/Tencent/tdesign-common/blob/develop/style/web/theme/_font.less>）；Geist（<https://vercel.com/font>）。

**结论**：采用 Arco / Linear 已验证的「Inter 打头」结构；中文选用与 Adobe Source Han Sans 同源、OFL 许可、由 Google Fonts / Fontsource 官方按 `unicode-range` 维护分区的 **Noto Sans SC Variable** 自托管。没有自创组合。

### 2.2 候选方案对比

| 候选 | 组成 | 优点 | 缺点 / 淘汰原因 | 结论 |
|---|---|---|---|---|
| **A. Inter Variable + Noto Sans SC Variable** | 西文 Inter + 中文 Noto Sans SC，均自托管 woff2 | OFL-1.1 无附加条款；两者均为 wght 100–900 可变字重；Fontsource 官方分区现成（CJK 101 片，总磁盘仅 4.5 MB）；覆盖 12,258 个常用汉字（GB2312 覆盖 6,730/6,763）；npm 一条命令可复现；与 Arco「Inter 在前」结构一致 | 分片文件数较多（103 个）；极生僻字未收录（走系统回退）；首次加载有 `font-display: swap` 的短暂切换 | **✅ 采用** |
| B. Inter + HarmonyOS Sans SC | 华为 HarmonyOS Sans 同家族西文+中文 | 拉丁与中文同一家族设计，协调性好；提供 Thin/Light/Regular/Medium/Bold/Black 6 个字重 | 许可为华为自定义协议而非 OFL：**可撤销**；要求在软件中「突出显示使用 HarmonyOS Sans」；**禁止对字体做任何修改**（子集化/切片属于修改，不能合法做）；不得独立再分发字体本身；官方只提供整包 ttf/otf，无官方 unicode-range woff2 分区 | ❌ 与「自托管 + 子集化」硬需求冲突 |
| C. Geist Sans + Noto Sans SC | Vercel Geist（OFL）+ Noto Sans SC | Geist 变量版 latin 仅约 29 KB，几何感强、有品牌调性；OFL 许可干净 | 中文仍需 Noto，最终仍是「西文 + Noto」；Geist 字形偏窄、几何特征强，与思源黑体在 12–16px 中文 UI 中混排不如 Inter 中性稳妥；国内社区混排验证少于 Inter | ❌ 备选（未来做品牌升级只需替换 Inter 的 2 个分片） |
| D. 纯系统字体栈（AntD / TDesign 做法） | 不加载 Web Font，`-apple-system, PingFang SC, Microsoft YaHei, ...` | 0 下载、0 维护、无 FOUT | macOS 苹方 / Windows 雅黑 / Linux Noto 或文泉驿的笔画、字面、字重差异明显；微软雅黑缺 500/600 真字重（Windows 下 500/600 会被映射到相邻字重或合成加粗）；部分 Linux/老旧 Android 可能缺中文字体；无法保证白底极简 UI 的一致性 | ❌ 不符合「成熟美学」跨平台一致性 |
| E. MiSans / 阿里巴巴普惠体 + Inter | 小米 MiSans 或阿里普惠体 + Inter | 现代感好、字重多（MiSans 10 字重），官方声明免费商用 | 均为厂商自定义「免费商用」条款而非 OFL（含禁止修改/禁止单独出售字体等限制，需逐条法务核对）；没有官方 unicode-range woff2 分区包，自行切片是否属于「修改」存在合规风险；npm 第三方包质量参差 | ❌ 合规成本高 |

### 2.3 西文 + 中文搭配理由

- **Inter（西文 / 数字）**：x-height 高、字怀开阔、数字清晰，在 12–16px 的小字号 UI 中可读性经过 Linear、GitHub 等产品长期验证；`wght` 100–900 单一变量文件覆盖全部字重，英文品牌词 “Web Tracking”、邮箱、验证码/密码点阵数字在浅色 `#1e66f5` 主色的极简界面中更利落、中性。
- **Noto Sans SC（中文）**：与 Adobe Source Han Sans（思源黑体）同源，是当代中文 UI 最主流的中性无衬线黑体：笔画粗细均匀、字面大小与 Inter 接近、重心稳，不会抢夺表单与蓝色主按钮的视觉层级；`wght` 100–900 可变字重，**Regular(400) / Medium(500) / SemiBold(600) / Bold(700) 均为真实字形**；登录标签的粗体（700）直接走真实 Bold 字形，不触发伪加粗。
- **混排机制**：`font-family` 中 Inter 在前，拉丁字母、数字、英文标点由 Inter 渲染；Inter 未覆盖的汉字与全角标点自动落到 Noto Sans SC；Noto 自带的 `latin` / `latin-ext` 分片作为西文兜底，保证任何情况下西文都不会掉出无衬线体系。两套字体同属「中性、现代、高 x-height」风格，基线与字重节奏协调。

## 3. 许可证核实

### 3.1 采用字体的许可结论

| 字体 | 许可 | 版权声明 | 核实要点 | 出处 |
|---|---|---|---|---|
| **Noto Sans SC** | SIL Open Font License 1.1 | `Copyright 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'`（见 `public/fonts/LICENSE-NotoSansSC-OFL.txt`） | OFL 允许免费使用（含商业用途）、研究、修改、再分发、嵌入/捆绑以及子集化；不得单独出售字体本身；修改版不得使用保留字体名 `Source`（本项目使用 Fontsource 生成的未修改子集，字体名仍为 `Noto Sans SC`，未使用 `Source`）；随字体附带版权与许可声明即可，无需在 UI 展示署名 | <https://github.com/google/fonts/tree/main/ofl/notosanssc>（`OFL.txt`）、<https://github.com/notofonts/noto-cjk>、Fontsource 包 `metadata.json`（`license: OFL-1.1`） |
| **Inter** | SIL Open Font License 1.1 | `Copyright (c) 2016 The Inter Project Authors (https://github.com/rsms/inter)`（见 `public/fonts/LICENSE-Inter-OFL.txt`） | 与上同：免费商用、可嵌入、可自托管、可子集化与再分发 | <https://github.com/rsms/inter>（`LICENSE.txt`）、<https://github.com/google/fonts/tree/main/ofl/inter>、Fontsource `metadata.json`（`license: OFL-1.1`） |

许可证全文已随字体放在 `public/fonts/LICENSE-NotoSansSC-OFL.txt` 与 `public/fonts/LICENSE-Inter-OFL.txt`，构建后位于 `/fonts/LICENSE-*.txt`，满足 OFL「随字体分发版权声明与许可文本」的要求，可随 Docker 镜像一起分发。

### 3.2 评估过但未采用字体的许可核实

| 字体 | 许可性质 | 与硬性要求的冲突 |
|---|---|---|
| **HarmonyOS Sans**（华为终端） | 厂商自定义免费商用授权（非 OFL） | 协议授予的是**可撤销**、非排他、免版税的许可；要求在软件中「突出显示使用 HarmonyOS Sans」；**不得对字体做任何修改**（无法合法子集化/切片）；字体不得独立再分发或出售。参考：华为开发者问答（<https://developer.huawei.com/consumer/cn/forum/topic/0214200912557763248>）、OpenHarmony `global_system_resources/LICENSE_Fonts`（<https://github.com/openharmony/global_system_resources/blob/master/LICENSE_Fonts>） |
| **MiSans**（小米） | 《MiSans 字体知识产权许可协议》（非 OFL） | 允许个人与企业免费使用（含商业用途），但字体知识产权归小米所有，协议含使用限制条款，非可自由修改/再分发的开源许可；官方仅提供整包下载。参考：<https://hyperos.mi.com/font> |
| **阿里巴巴普惠体** | 厂商免费商用声明（非 OFL） | 官方声明免费商用，但属厂商自定义条款（禁止单独出售字体、修改后再分发等限制）；官方仅提供整包字体文件，无 unicode-range woff2 分区包 |

**结论**：在「免费可商用 + 可自托管进 Docker 静态镜像 + 可合法切片/子集化 + 条款不可撤销」四项约束下，只有 OFL-1.1 的 **Inter + Noto Sans SC** 完全满足，故最终采用。

## 4. 字重说明

- **Inter Variable**：`wght` 轴 100–900（默认 400），FontTools 抽检 `fvar` 为 `(100, 400, 900)`；本方案只引入正体（normal），不引入 italic。
- **Noto Sans SC Variable**：`wght` 轴 100–900（`fvar` 为 `(100, 100, 900)`，默认实例为 Thin，但 CSS 里每个 `@font-face` 都声明 `font-weight: 100 900`，浏览器按元素的 `font-weight` 落到对应轴值，正文默认 400 即为常规体）。
- UI 字重（对照当前 `src/index.css`）：`400` 正文/输入框（默认）、`500` 头像遮罩/提示/切换链接、`600` 主按钮；设计需求中的登录标签粗体（`700`，或 `<strong>`/`<b>`）同样命中真实 Bold 字形。全部由同一个变量分片提供，**不需要为不同字重额外下载文件**。
- `src/index.css` 已设 `font-synthesis: none`，不会出现浏览器伪加粗/伪斜体。

## 5. 资产清单与体积

### 5.1 分组汇总

| 分组 | 文件 | 数量 | 字节 | KiB |
|---|---|---:|---:|---:|
| Inter Variable（西文） | `inter-latin-wght-normal.woff2`（48,368 B）、`inter-latin-ext-wght-normal.woff2`（85,164 B） | 2 | 133,532 | 130.4 |
| Noto Sans SC Variable — 数字分片 | `noto-sans-sc-{4,5,6,21…91,97…119}-wght-normal.woff2` | 97 | 4,448,664 | 4,344.4 |
| Noto Sans SC Variable — 命名分片 | `noto-sans-sc-{latin,latin-ext,cyrillic,vietnamese}-wght-normal.woff2` | 4 | 51,880 | 50.7 |
| 许可证文本 | `LICENSE-Inter-OFL.txt`（4,380 B）、`LICENSE-NotoSansSC-OFL.txt`（4,388 B） | 2 | 8,768 | 8.6 |
| **合计** | | **105** | **4,642,844** | **4,534.0（≈ 4.43 MiB）** |

- woff2 字体小计：**4,634,076 B ≈ 4.42 MiB**（103 个），全量放进 Docker 镜像也仅 4.4 MiB。
- 最大文件：`inter-latin-ext-wght-normal.woff2` 85,164 B；Noto 最大分片 `noto-sans-sc-119-wght-normal.woff2` 76,324 B；最小 `noto-sans-sc-97-wght-normal.woff2` 2,072 B。
- 全部 103 个文件的逐个体积与覆盖说明见 [§11 附录](#11-附录全部字体文件体积清单)。

### 5.2 命名规则

- `inter-{latin,latin-ext}-wght-normal.woff2`：Inter 西文基础区 / 扩展区，正体，wght 变量。
- `noto-sans-sc-{id}-wght-normal.woff2`：Noto Sans SC 官方 unicode-range 数字分片（id 非连续，是 Google Fonts 的分片编号）。
- `noto-sans-sc-{latin,latin-ext,cyrillic,vietnamese}-wght-normal.woff2`：Noto 官方命名分片（西文/西里尔/越南语兜底）。
- 文件名与 Fontsource 上游完全一致，便于用 sha256 与上游比对。

## 6. 分片加载与体积控制

### 6.1 加载机制

1. 每个 `@font-face` 都带 `unicode-range`，浏览器在排版时会计算文本实际用到的码位，**只请求命中的分片**，未命中分片永不下载。
2. 同一分片的 `font-weight: 100 900` 覆盖全部字重：400/500/600/700 共用同一个文件，不会因字重翻倍下载。
3. `font-display: swap`：字体到达前先用回退链中的系统字体显示，避免白屏；字体到达后切换。
4. `format("woff2")`：可变字体使用标准 woff2 容器 + `font-weight: 100 900` 描述符即可被现代浏览器识别；Fontsource 原始 CSS 里的 `format("woff2-variations")` 是旧语法，部分浏览器不认，已统一改为 `format("woff2")`（文件本身未改动）。

### 6.2 实际下载预算（按当前项目源码测算）

| 场景 | 非 ASCII 字符数 | 命中 Noto 分片 | 合计下载（含 48,368 B 的 Inter latin） |
|---|---:|---|---:|
| 界面/逻辑源码（`App.tsx` + `components/` + `lib/`，含注释） | 261 | 13 片 = 726,736 B | 775,104 B ≈ **0.74 MiB** |
| 全部源码 + 样式 + 入口 HTML（含注释、CSS 文案） | 298 | 14 片（13 个汉字片 + Noto latin 兜底） = 791,076 B | 839,444 B ≈ **0.80 MiB**（上限） |
| 极端：101 个 Noto 分片全部被触发 | — | 101 片 = 4,500,544 B | 4.50 MB（仍 **< 8 MB**） |
| 磁盘全量（所有分片 + 许可证） | — | — | 4.43 MiB |

> 说明：上述为「这些源码中的全部字符都出现在页面上」的保守上限；实际登录页只会更少。`inter-latin-ext-wght-normal.woff2`（85 KB）默认不触发，只有出现 `é ü ñ ł ž` 等扩展拉丁字符时才按需加载；Noto 的 `cyrillic` / `vietnamese` 等命名分片同理按需。

### 6.3 覆盖范围与取舍

- Noto 101 个分片去重后共覆盖 **15,609 个码位**，其中 CJK 统一表意文字（U+4E00–9FFF）**12,258 字**，覆盖 GB2312 全部 6,763 个汉字中的 **6,730 个（99.5%）**，另有 181 个中文标点/全角符号以及假名、韩文、注音等。当前项目源码中出现的 298 个非 ASCII 字符**全部命中**，无遗漏。
- 未收录的生僻字（部分人名用字、CJK 扩展 B 等）由字体栈中紧随其后的系统字体（`PingFang SC` / `微软雅黑` / `Noto Sans CJK SC`）渲染，不会出现「豆腐块」，仅字形风格与 Noto 略有差异。
- **为什么不用「GB2312 常用字精简单文件」**：单文件需要自己维护字符集、为每个字重单独生成，且首屏一次下载 1–2 MB；官方 `unicode-range` 分区由 Google Fonts 维护，浏览器按页面字符只取所需分片（当前登录页实测预算 < 0.8 MiB），缓存粒度更细，全量磁盘 4.5 MB 也已远低于 8 MB 预算——所以 **采用官方分区子集，不自行精简**。
- **为什么保留 Noto 的 4 个命名分片**：合计仅 50.7 KiB，保留后与上游官方分区一一对应，`scripts/sync-fonts.mjs` 可以直接按官方 CSS 全量重建，降低维护成本；如追求极致精简，可在脚本中过滤 `cyrillic` / `vietnamese` / `latin-ext`（`latin` 建议保留作兜底）。
- **为什么 Inter 只取 `latin` + `latin-ext`**：中文项目用不到西里尔/希腊/越南语；`latin` 约 48 KB 首屏必载，`latin-ext` 85 KB 仅在出现带变音符号的西文时加载；即使缺字，Noto 自带的 `latin` / `latin-ext` 分片与系统字体也能兜底。

## 7. 接入说明（给后续接线 Agent）

1. **推荐接线**：在 `src/main.tsx` 中，`import './index.css'` 之后追加一行 `import './fonts.css'`。

   ```ts
   import './index.css'
   import './fonts.css'
   ```

   顺序很重要：`index.css` 与 `fonts.css` 都有 `:root { font-family: ... }`（同优先级），后加载者生效；放在后面即可让自托管字体栈接管全站，无需改动 `index.css`。

2. **替代方式**：保持 import 顺序不变，把 `src/index.css` 中 `:root` 的 `font-family` 整段替换为 `font-family: var(--font-sans);`（变量由 `fonts.css` 提供）。
3. 不需要改任何 `font-weight`：现有的 500 / 600 会直接落到变量字体的真实字重；登录标签使用 700（粗体）时同样命中真实 Bold。
4. **已在临时副本验证**：在 `index.css` 后 import `fonts.css` 后执行 `npm run build`，`tsc --noEmit && vite build` 通过；`dist/fonts/` 含全部 105 个文件；产物 CSS 100.13 kB（gzip 35.52 kB），`/fonts/*.woff2` URL 原样保留，`font-family` 为自托管栈，且 `fonts.css` 的 `:root` 位于 `index.css` 的 `:root` 之后。
5. **（可选）Nginx 缓存**：当前 `nginx.conf` 只为 `/assets/` 配置了长缓存，`/fonts/` 走默认策略。可在 `nginx.conf` 增加如下片段以启用长缓存（字体文件名含版本，更新即换名）：

   ```nginx
   location /fonts/ {
       try_files $uri =404;
       add_header Cache-Control "public, max-age=31536000, immutable";
   }
   ```

   不修改也能正常工作，只是重复访问时可能产生 304 协商请求。
6. **部署路径假设**：CSS 中使用绝对路径 `/fonts/...`，前提是站点部署在根路径 `/`（与当前 `vite.config.ts` 默认 `base: '/'`、Nginx `root /usr/share/nginx/html` 一致）。若将来改为子路径部署，需要同步调整 `base` 与 `fonts.css` 中的 URL 前缀（在 `scripts/sync-fonts.mjs` 中加前缀参数）。
7. 不要在 `index.html` 里 `preload` 全部中文字体；最多预加载 `inter-latin-wght-normal.woff2`（48 KB）：

   ```html
   <link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin />
   ```

## 8. 字体更新方法

### 8.1 自动同步（推荐）

```bash
# 1. 编辑 scripts/sync-fonts.mjs 顶部 SOURCES 中的 version（当前 Inter / Noto 均为 5.3.2）
# 2. 在项目根目录执行（无需 npm install，仅需 Node 18+ 与系统 tar）
node scripts/sync-fonts.mjs
# 3. 验证（可选）
ls public/fonts/*.woff2 | wc -l
npm run build && ls dist/fonts | wc -l
```

脚本行为：

- 优先从 `https://registry.npmmirror.com` 拉取固定版本的 Fontsource 包（本环境实测可直连），失败自动回退 `https://registry.npmjs.org`；下载后校验为 gzip 包。
- Inter 只复制 `inter-{latin,latin-ext}-wght-normal.woff2`；Noto 复制全部 `noto-sans-sc-*-wght-normal.woff2`；复制前校验 `wOF2` 魔数与文件大小，拒绝 HTML 错误页/截断文件。
- 清理 `public/fonts/` 中旧版本残留的 `.woff2`（只动该目录下的 woff2）。
- 按上游 `index.css` 重新生成 `src/fonts.css`：改写 URL 为 `/fonts/...`、`format("woff2")`、补充中文分片注释（自动标注该片覆盖的字符类别与项目源码命中的字）。
- 许可证优先从上游 GitHub 原文获取，超时/失败时回退 npm 包内 `LICENSE`（同为 OFL 全文）。

### 8.2 手动等价步骤（不依赖脚本）

```bash
WORK=/tmp/font-sync && rm -rf "$WORK" && mkdir -p "$WORK/inter" "$WORK/noto" && cd "$WORK"

# 1) 从 npmmirror 下载 Fontsource 包（不安装、不改 package.json）
npm pack @fontsource-variable/inter@5.3.2 --registry=https://registry.npmmirror.com
npm pack @fontsource-variable/noto-sans-sc@5.3.2 --registry=https://registry.npmmirror.com

# 2) 分别解压（两个包解压后都叫 package/，不能放在同一目录）
tar xzf fontsource-variable-inter-5.3.2.tgz -C inter
tar xzf fontsource-variable-noto-sans-sc-5.3.2.tgz -C noto

# 3) 复制字体与许可证到项目
DEST=/home/archtomo/project/web-tracking/public/fonts
cp inter/package/files/inter-latin-wght-normal.woff2 \
   inter/package/files/inter-latin-ext-wght-normal.woff2 "$DEST/"
cp noto/package/files/noto-sans-sc-*-wght-normal.woff2 "$DEST/"
cp inter/package/LICENSE "$DEST/LICENSE-Inter-OFL.txt"
cp noto/package/LICENSE "$DEST/LICENSE-NotoSansSC-OFL.txt"

# 4) 重新生成 src/fonts.css：直接重跑 node scripts/sync-fonts.mjs 最稳妥（会重新下载并覆盖同名文件）
```

> 若网络连 npmmirror 也失败：把 `--registry` 换成 `https://registry.npmjs.org`，或从厂商/上游 GitHub Releases 手动获取后按相同文件名放入 `public/fonts/`，再按 `docs/fonts.md` 与 `scripts/sync-fonts.mjs` 的规则更新 CSS。

### 8.3 更新后检查清单

```bash
# 字体文件数量应为 103（Inter 2 + Noto 101；若上游分区变化，以 fonts.css 的 @font-face 数量为准，两者必须一致）
ls public/fonts/*.woff2 | wc -l

# 必须全部识别为 Web Open Font Format (Version 2)，下列命令应输出 0
file public/fonts/*.woff2 | grep -vc "Web Open Font Format (Version 2)"

# 魔数检查：全部应以 wOF2 开头（输出 103）
for f in public/fonts/*.woff2; do head -c 4 "$f"; echo; done | grep -c '^wOF2$'

# CSS URL 与磁盘文件一一对应（脚本生成时已强校验；也可用 Node/PostCSS 检查）
```

## 9. 注意事项与已知坑

1. **CSS 加载顺序（最容易踩）**：`fonts.css` 与 `index.css` 都声明 `:root { font-family }`，必须让 `fonts.css` 在 `index.css` 之后加载；否则页面仍显示旧系统字体栈，自托管字体完全不会被使用。
2. **Windows 下的字重映射**：回退到系统字体时（字体加载失败、禁用 Web Font、或极生僻字），Windows 的微软雅黑只有 Light / Regular / Bold，`font-weight: 500/600` 会被浏览器映射到 400 或 700（旧引擎可能合成加粗）；启用自托管 Noto 后 500/600 均有真实字形。`font-synthesis: none` 可阻止回退字体被伪加粗。
3. **回退链**：`Inter Variable → Noto Sans SC Variable → -apple-system → BlinkMacSystemFont → Segoe UI → PingFang SC → Hiragino Sans GB → Microsoft YaHei → Noto Sans CJK SC → Helvetica Neue → Arial → emoji → sans-serif`。Linux 桌面若未安装 Noto Sans CJK，生僻字最终由 `sans-serif`（fontconfig 兜底）渲染；链尾的 `sans-serif` 必须保留。
4. **中文引号/破折号会走 Inter**：Inter 的 `latin` 分片包含 U+2000–206F 通用标点，因此弯引号 “ ”、破折号 —、省略号 … 会优先使用 Inter 的西文字形（比例宽度）；中文全角标点 ，。：；！？（）、《》 在 Noto 分片中由 Noto 渲染。这是 Arco「Inter 在前」方案的固有特性，属可接受默认。若设计要求中文引号也必须全角，可从 Inter `latin` 的 `unicode-range` 中去掉 `U+2000-206F`（或把 Noto 提到 Inter 前面，但那样英文标点也会变成 Noto 风格）。
5. **生僻字覆盖边界**：Noto 官方分区是「常用字优先」的子集（12,258 个基本汉字），并非全量 CJK；人名/地名中的极生僻字回退系统字体属于预期行为。若业务必须 100% 覆盖，需要自建子集（体积会明显超过 8 MB 预算），需另行评估。
6. **FOUT（字体切换闪烁）**：`font-display: swap` 下，首次访问在字体到达前会短暂显示系统字体；中文首屏约 0.7–0.8 MiB，慢网下可能看见一次切换。这是「不阻塞渲染」的取舍；若更在意稳定，可只预加载 48 KB 的 Inter latin，不要预加载全部分片（会抵消按需加载）。
7. **分片重叠**：官方 unicode-range 之间有少量重叠（Noto 约 674 个码位、Inter latin 与 latin-ext 间 3 个组合变音符），仅在这些极少数字符出现时才会多拉一个分片，无功能影响；为保证与上游一致未手工改动 range。
8. **字体族名带 `Variable` 后缀**：`"Inter Variable"` / `"Noto Sans SC Variable"` 与 Fontsource 保持一致，可避免与本机已安装的静态 `Inter` / `Noto Sans SC` 重名，确保浏览器一定使用自托管文件。不要在别处改成 `"Inter"` 或 `"Noto Sans SC"`，否则可能与本地字体混淆。
9. **Noto 可变字体内部默认实例是 Thin**：文件内部默认 `wght=100`，但 CSS 用 `font-weight: 100 900` 与元素实际字重驱动轴值；正文默认 `font-weight: 400`，显示正常常规体。不要删掉 `font-weight: 100 900` 描述符，否则浏览器会把整页渲染成 Thin。
10. **`format("woff2")` 与旧浏览器**：不支持可变字体的旧浏览器（IE11、很旧的 Android WebView）可能使用默认实例或直接回退系统字体链，页面仍可用；现代浏览器（Chrome 62+ / Firefox 62+ / Safari 11+ / iOS 11+）均正常。
11. **Vite 对 `/fonts/` 绝对路径不做哈希**：文件来自 `public/`，构建只做原样拷贝；这是预期行为（URL 不带 hash，靠文件名与 Nginx 缓存策略控制更新）。
12. **不要依赖 Google Fonts / jsDelivr**：本环境实测 `cdn.jsdelivr.net` 不可达，`fonts.googleapis.com` 也不应作为运行时依赖；本方案运行时全部同源加载 `/fonts/*.woff2`，仅在开发机更新字体时访问 npmmirror / npmjs / GitHub。
13. **`scripts/sync-fonts.mjs` 依赖**：仅在开发机运行，需要 Node 18+（使用内置 `fetch`）与系统 `tar`；Dockerfile 构建阶段不运行该脚本（字体文件已提交在 `public/fonts/`，随源码进入镜像）。

## 10. 验证记录（2026-12-24）

| 检查项 | 结果 |
|---|---|
| 文件数量 | `ls public/fonts \| wc -l` → 105（103 woff2 + 2 许可证）；`ls public/fonts/inter-*.woff2` → 2；`ls public/fonts/noto-sans-sc-*.woff2` → 101 |
| 格式识别 | `file public/fonts/*.woff2` → 103/103 为 `Web Open Font Format (Version 2), TrueType, version 1.0`；无 HTML/JSON 错误页、无 0 字节文件 |
| 魔数/体积 | 103 个文件全部以 `wOF2` 开头；最小 2,072 B，最大 85,164 B，总计 4,634,076 B |
| 字体内部结构（FontTools 抽检） | Inter latin / latin-ext：`wght = (100, 400, 900)`，Version 4.001；Noto `119` / `4` / `latin` 分片：`wght = (100, 100, 900)`，Version 2.004-H2 |
| `src/fonts.css` 解析（PostCSS） | 103 条 `@font-face`；`font-family` 仅 `"Inter Variable"` 与 `"Noto Sans SC Variable"`；全部 `font-style: normal`、`font-display: swap`、`font-weight: 100 900`、`src: url("/fonts/….woff2") format("woff2")`；103 个 URL 与磁盘文件一一对应，无多余/缺失 |
| 项目字符覆盖 | 源码 298 个非 ASCII 字符全部命中 Noto/Inter 分片，无缺失 |
| 构建接入（临时副本） | 在 `index.css` 后 `import './fonts.css'` → `npm run build` 成功；`dist/fonts/` 105 个文件；产物 CSS 100.13 kB（gzip 35.52 kB）；`/fonts/*.woff2` 保留；`fonts.css` 的 `:root` 位于 `index.css` 的 `:root` 之后 |
| 外部运行时依赖 | 0（全部 `/fonts/*.woff2` 同源加载） |

## 11. 附录：全部字体文件体积清单

> 共 103 个 woff2，按 `src/fonts.css` 中 `@font-face` 的顺序排列；覆盖说明与 CSS 中每条规则上方的中文注释一致。

| # | 文件 | 字节 | KiB | 覆盖说明（与 fonts.css 注释一致） |
|---:|---|---:|---:|---|
| 1 | `inter-latin-ext-wght-normal.woff2` | 85,164 | 83.2 | Inter 西文扩展区：带变音符号的拉丁字母（é ü ñ ł ž 等）、货币与排版符号；页面出现这些字符时才按需加载 |
| 2 | `inter-latin-wght-normal.woff2` | 48,368 | 47.2 | Inter 西文基础区：A–Z、a–z、0–9、英文标点与常用符号（U+0000–00FF、U+2000–206F 等）；首屏必载（约 48 KB） |
| 3 | `noto-sans-sc-4-wght-normal.woff2` | 3,764 | 3.7 | [分片 4] 符号/表情/兼容字符 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 4 | `noto-sans-sc-5-wght-normal.woff2` | 20,044 | 19.6 | [分片 5] 中文标点/全角符号 122 个 + 符号/表情/兼容字符 16 个；当前项目未用到，出现对应字符时才按需加载 |
| 5 | `noto-sans-sc-6-wght-normal.woff2` | 11,388 | 11.1 | [分片 6] 汉字 38 个 + 中文标点/全角符号 52 个 + 符号/表情/兼容字符 48 个；当前项目未用到，出现对应字符时才按需加载 |
| 6 | `noto-sans-sc-21-wght-normal.woff2` | 11,276 | 11.0 | [分片 21] 汉字 37 个 + 韩文谚文 77 个 + 符号/表情/兼容字符 24 个；当前项目未用到，出现对应字符时才按需加载 |
| 7 | `noto-sans-sc-22-wght-normal.woff2` | 65,220 | 63.7 | [分片 22] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 8 | `noto-sans-sc-23-wght-normal.woff2` | 56,700 | 55.4 | [分片 23] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 9 | `noto-sans-sc-24-wght-normal.woff2` | 62,552 | 61.1 | [分片 24] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 10 | `noto-sans-sc-25-wght-normal.woff2` | 58,224 | 56.9 | [分片 25] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 11 | `noto-sans-sc-26-wght-normal.woff2` | 50,744 | 49.6 | [分片 26] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 12 | `noto-sans-sc-27-wght-normal.woff2` | 47,324 | 46.2 | [分片 27] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 13 | `noto-sans-sc-28-wght-normal.woff2` | 50,016 | 48.8 | [分片 28] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 14 | `noto-sans-sc-29-wght-normal.woff2` | 53,848 | 52.6 | [分片 29] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 15 | `noto-sans-sc-30-wght-normal.woff2` | 54,416 | 53.1 | [分片 30] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 16 | `noto-sans-sc-31-wght-normal.woff2` | 47,084 | 46.0 | [分片 31] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 17 | `noto-sans-sc-32-wght-normal.woff2` | 52,368 | 51.1 | [分片 32] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 18 | `noto-sans-sc-33-wght-normal.woff2` | 47,332 | 46.2 | [分片 33] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 19 | `noto-sans-sc-34-wght-normal.woff2` | 46,748 | 45.7 | [分片 34] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 20 | `noto-sans-sc-35-wght-normal.woff2` | 50,464 | 49.3 | [分片 35] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 21 | `noto-sans-sc-36-wght-normal.woff2` | 41,692 | 40.7 | [分片 36] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 22 | `noto-sans-sc-37-wght-normal.woff2` | 53,356 | 52.1 | [分片 37] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 23 | `noto-sans-sc-38-wght-normal.woff2` | 54,424 | 53.1 | [分片 38] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 24 | `noto-sans-sc-39-wght-normal.woff2` | 51,616 | 50.4 | [分片 39] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 25 | `noto-sans-sc-40-wght-normal.woff2` | 46,432 | 45.3 | [分片 40] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 26 | `noto-sans-sc-41-wght-normal.woff2` | 36,284 | 35.4 | [分片 41] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 27 | `noto-sans-sc-42-wght-normal.woff2` | 45,432 | 44.4 | [分片 42] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 28 | `noto-sans-sc-43-wght-normal.woff2` | 46,488 | 45.4 | [分片 43] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 29 | `noto-sans-sc-44-wght-normal.woff2` | 54,096 | 52.8 | [分片 44] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 30 | `noto-sans-sc-45-wght-normal.woff2` | 67,436 | 65.9 | [分片 45] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 31 | `noto-sans-sc-46-wght-normal.woff2` | 57,520 | 56.2 | [分片 46] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 32 | `noto-sans-sc-47-wght-normal.woff2` | 55,972 | 54.7 | [分片 47] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 33 | `noto-sans-sc-48-wght-normal.woff2` | 50,616 | 49.4 | [分片 48] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 34 | `noto-sans-sc-49-wght-normal.woff2` | 52,768 | 51.5 | [分片 49] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 35 | `noto-sans-sc-50-wght-normal.woff2` | 45,724 | 44.7 | [分片 50] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 36 | `noto-sans-sc-51-wght-normal.woff2` | 41,476 | 40.5 | [分片 51] 汉字 138 个；当前项目未用到，出现对应字符时才按需加载 |
| 37 | `noto-sans-sc-52-wght-normal.woff2` | 51,772 | 50.6 | [分片 52] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 38 | `noto-sans-sc-53-wght-normal.woff2` | 43,284 | 42.3 | [分片 53] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 39 | `noto-sans-sc-54-wght-normal.woff2` | 51,816 | 50.6 | [分片 54] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 40 | `noto-sans-sc-55-wght-normal.woff2` | 47,948 | 46.8 | [分片 55] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 41 | `noto-sans-sc-56-wght-normal.woff2` | 53,332 | 52.1 | [分片 56] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 42 | `noto-sans-sc-57-wght-normal.woff2` | 55,348 | 54.1 | [分片 57] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 43 | `noto-sans-sc-58-wght-normal.woff2` | 57,468 | 56.1 | [分片 58] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 44 | `noto-sans-sc-59-wght-normal.woff2` | 47,504 | 46.4 | [分片 59] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 45 | `noto-sans-sc-60-wght-normal.woff2` | 41,300 | 40.3 | [分片 60] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 46 | `noto-sans-sc-61-wght-normal.woff2` | 45,096 | 44.0 | [分片 61] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 47 | `noto-sans-sc-62-wght-normal.woff2` | 58,956 | 57.6 | [分片 62] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 48 | `noto-sans-sc-63-wght-normal.woff2` | 49,052 | 47.9 | [分片 63] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 49 | `noto-sans-sc-64-wght-normal.woff2` | 41,408 | 40.4 | [分片 64] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 50 | `noto-sans-sc-65-wght-normal.woff2` | 41,392 | 40.4 | [分片 65] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 51 | `noto-sans-sc-66-wght-normal.woff2` | 52,620 | 51.4 | [分片 66] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 52 | `noto-sans-sc-67-wght-normal.woff2` | 52,464 | 51.2 | [分片 67] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 53 | `noto-sans-sc-68-wght-normal.woff2` | 41,380 | 40.4 | [分片 68] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 54 | `noto-sans-sc-69-wght-normal.woff2` | 55,520 | 54.2 | [分片 69] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 55 | `noto-sans-sc-70-wght-normal.woff2` | 42,080 | 41.1 | [分片 70] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 56 | `noto-sans-sc-71-wght-normal.woff2` | 47,768 | 46.6 | [分片 71] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 57 | `noto-sans-sc-72-wght-normal.woff2` | 46,916 | 45.8 | [分片 72] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 58 | `noto-sans-sc-73-wght-normal.woff2` | 39,096 | 38.2 | [分片 73] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 59 | `noto-sans-sc-74-wght-normal.woff2` | 56,260 | 54.9 | [分片 74] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 60 | `noto-sans-sc-75-wght-normal.woff2` | 43,824 | 42.8 | [分片 75] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 61 | `noto-sans-sc-76-wght-normal.woff2` | 48,240 | 47.1 | [分片 76] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 62 | `noto-sans-sc-77-wght-normal.woff2` | 36,664 | 35.8 | [分片 77] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 63 | `noto-sans-sc-78-wght-normal.woff2` | 48,916 | 47.8 | [分片 78] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 64 | `noto-sans-sc-79-wght-normal.woff2` | 41,064 | 40.1 | [分片 79] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 65 | `noto-sans-sc-80-wght-normal.woff2` | 32,448 | 31.7 | [分片 80] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 66 | `noto-sans-sc-81-wght-normal.woff2` | 47,504 | 46.4 | [分片 81] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 67 | `noto-sans-sc-82-wght-normal.woff2` | 46,008 | 44.9 | [分片 82] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 68 | `noto-sans-sc-83-wght-normal.woff2` | 43,356 | 42.3 | [分片 83] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 69 | `noto-sans-sc-84-wght-normal.woff2` | 32,516 | 31.8 | [分片 84] 汉字 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 70 | `noto-sans-sc-85-wght-normal.woff2` | 26,768 | 26.1 | [分片 85] 汉字 88 个 + 韩文谚文 19 个 + 注音符号 1 个 + 符号/表情/兼容字符 31 个；当前项目未用到，出现对应字符时才按需加载 |
| 71 | `noto-sans-sc-86-wght-normal.woff2` | 33,428 | 32.6 | [分片 86] 中文标点/全角符号 15 个 + 日文假名 43 个 + 注音符号 35 个 + 符号/表情/兼容字符 46 个；当前项目未用到，出现对应字符时才按需加载 |
| 72 | `noto-sans-sc-87-wght-normal.woff2` | 7,956 | 7.8 | [分片 87] 符号/表情/兼容字符 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 73 | `noto-sans-sc-88-wght-normal.woff2` | 7,228 | 7.1 | [分片 88] 符号/表情/兼容字符 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 74 | `noto-sans-sc-89-wght-normal.woff2` | 10,792 | 10.5 | [分片 89] 符号/表情/兼容字符 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 75 | `noto-sans-sc-90-wght-normal.woff2` | 9,224 | 9.0 | [分片 90] 符号/表情/兼容字符 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 76 | `noto-sans-sc-91-wght-normal.woff2` | 8,616 | 8.4 | [分片 91] 西文字符 66 个 + 符号/表情/兼容字符 73 个；当前项目未用到，出现对应字符时才按需加载 |
| 77 | `noto-sans-sc-97-wght-normal.woff2` | 2,072 | 2.0 | [分片 97] 西文字符 56 个 + 符号/表情/兼容字符 83 个；当前项目未用到，出现对应字符时才按需加载 |
| 78 | `noto-sans-sc-98-wght-normal.woff2` | 3,412 | 3.3 | [分片 98] 西文字符 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 79 | `noto-sans-sc-99-wght-normal.woff2` | 9,696 | 9.5 | [分片 99] 西文字符 139 个；当前项目未用到，出现对应字符时才按需加载 |
| 80 | `noto-sans-sc-100-wght-normal.woff2` | 64,376 | 62.9 | [分片 100] 汉字 177 个 + 中文标点/全角符号 5 个 + 符号/表情/兼容字符 6 个；当前项目未用到，出现对应字符时才按需加载 |
| 81 | `noto-sans-sc-101-wght-normal.woff2` | 58,028 | 56.7 | [分片 101] 汉字 164 个 + 中文标点/全角符号 5 个 + 西文字符 1 个 + 符号/表情/兼容字符 18 个；当前项目未用到，出现对应字符时才按需加载 |
| 82 | `noto-sans-sc-102-wght-normal.woff2` | 60,516 | 59.1 | [分片 102] 汉字 169 个 + 中文标点/全角符号 4 个 + 西文字符 1 个 + 符号/表情/兼容字符 14 个；当前项目未用到，出现对应字符时才按需加载 |
| 83 | `noto-sans-sc-103-wght-normal.woff2` | 63,732 | 62.2 | [分片 103] 汉字 178 个 + 中文标点/全角符号 4 个 + 日文假名 1 个 + 西文字符 1 个 + 符号/表情/兼容字符 4 个；当前项目未用到，出现对应字符时才按需加载 |
| 84 | `noto-sans-sc-104-wght-normal.woff2` | 61,404 | 60.0 | [分片 104] 汉字 180 个 + 中文标点/全角符号 2 个 + 符号/表情/兼容字符 6 个；当前项目未用到，出现对应字符时才按需加载 |
| 85 | `noto-sans-sc-105-wght-normal.woff2` | 61,612 | 60.2 | [分片 105] 汉字 179 个 + 中文标点/全角符号 1 个 + 韩文谚文 3 个 + 西文字符 1 个 + 符号/表情/兼容字符 4 个；当前项目未用到，出现对应字符时才按需加载 |
| 86 | `noto-sans-sc-106-wght-normal.woff2` | 62,444 | 61.0 | [分片 106] 汉字 180 个 + 中文标点/全角符号 2 个 + 西文字符 1 个 + 符号/表情/兼容字符 5 个；当前项目未用到，出现对应字符时才按需加载 |
| 87 | `noto-sans-sc-107-wght-normal.woff2` | 60,828 | 59.4 | [分片 107] 汉字 181 个 + 中文标点/全角符号 1 个 + 符号/表情/兼容字符 6 个；含项目源码用字「匹」等，按 unicode-range 按需加载 |
| 88 | `noto-sans-sc-108-wght-normal.woff2` | 64,340 | 62.8 | [分片 108] 汉字 186 个 + 西文字符 1 个 + 符号/表情/兼容字符 1 个；含项目源码用字「叠 钮」等，按 unicode-range 按需加载 |
| 89 | `noto-sans-sc-109-wght-normal.woff2` | 60,208 | 58.8 | [分片 109] 汉字 182 个 + 中文标点/全角符号 1 个 + 西文字符 1 个 + 符号/表情/兼容字符 4 个；含项目源码用字「忽 盐」等，按 unicode-range 按需加载 |
| 90 | `noto-sans-sc-110-wght-normal.woff2` | 61,188 | 59.8 | [分片 110] 汉字 184 个 + 中文标点/全角符号 3 个 + 符号/表情/兼容字符 1 个；含项目源码用字「凭 旦 框 毫 覆」等，按 unicode-range 按需加载 |
| 91 | `noto-sans-sc-111-wght-normal.woff2` | 62,400 | 60.9 | [分片 111] 汉字 187 个 + 中文标点/全角符号 1 个；含项目源码用字「淡 侧 填 替 横 裁 阶」等，按 unicode-range 按需加载 |
| 92 | `noto-sans-sc-112-wght-normal.woff2` | 57,460 | 56.1 | [分片 112] 汉字 186 个 + 西文字符 2 个；含项目源码用字「拟 储 默 败 挂 触 避 占」等，按 unicode-range 按需加载 |
| 93 | `noto-sans-sc-113-wght-normal.woff2` | 58,428 | 57.1 | [分片 113] 汉字 185 个 + 西文字符 3 个；含项目源码用字「圆 哈 误 右 尾 屏 左 旧」等，按 unicode-range 按需加载 |
| 94 | `noto-sans-sc-114-wght-normal.woff2` | 57,740 | 56.4 | [分片 114] 汉字 186 个 + 西文字符 1 个 + 符号/表情/兼容字符 1 个；含项目源码用字「输 纯 蓝 停 希 否 域 层」等，按 unicode-range 按需加载 |
| 95 | `noto-sans-sc-115-wght-normal.woff2` | 56,264 | 54.9 | [分片 115] 汉字 186 个 + 中文标点/全角符号 1 个 + 西文字符 1 个；含项目源码用字「； 画 切 失 按 预 仅 写」等，按 unicode-range 按需加载 |
| 96 | `noto-sans-sc-116-wght-normal.woff2` | 52,796 | 51.6 | [分片 116] 汉字 183 个 + 中文标点/全角符号 3 个 + 西文字符 2 个；含项目源码用字「像 密 端 存 改 模 再 据」等，按 unicode-range 按需加载 |
| 97 | `noto-sans-sc-117-wght-normal.woff2` | 52,228 | 51.0 | [分片 117] 汉字 182 个 + 中文标点/全角符号 3 个 + 西文字符 1 个 + 符号/表情/兼容字符 2 个；含项目源码用字「头 码 册 传 示 取 保 并」等，按 unicode-range 按需加载 |
| 98 | `noto-sans-sc-118-wght-normal.woff2` | 45,992 | 44.9 | [分片 118] 汉字 179 个 + 中文标点/全角符号 3 个 + 西文字符 6 个；含项目源码用字「用 户 入 注 名 录 登 后」等，按 unicode-range 按需加载 |
| 99 | `noto-sans-sc-119-wght-normal.woff2` | 76,324 | 74.5 | [分片 119] 汉字 9 个 + 中文标点/全角符号 5 个 + 日文假名 135 个 + 注音符号 1 个 + 西文字符 117 个 + 符号/表情/兼容字符 9 个；含项目源码用字「。 ， ： 的 一 、 新 中」等，按 unicode-range 按需加载 |
| 100 | `noto-sans-sc-cyrillic-wght-normal.woff2` | 9,896 | 9.7 | [cyrillic] 西里尔字母兜底（俄文等） |
| 101 | `noto-sans-sc-vietnamese-wght-normal.woff2` | 8,976 | 8.8 | [vietnamese] 越南语拉丁字母兜底 |
| 102 | `noto-sans-sc-latin-ext-wght-normal.woff2` | 8,128 | 7.9 | [latin-ext] 西文扩展字符兜底（正常情况下由前面的 Inter Variable 渲染） |
| 103 | `noto-sans-sc-latin-wght-normal.woff2` | 24,880 | 24.3 | [latin] 西文基础字符兜底（正常情况下由前面的 Inter Variable 渲染，仅当 Inter 缺字时生效） |

许可证文本（非 woff2）：

| 文件 | 字节 | 说明 |
|---|---:|---|
| `LICENSE-Inter-OFL.txt` | 4,380 | Inter 的 SIL OFL 1.1 全文（上游 rsms/inter 的 `LICENSE.txt`，版权行：`Copyright (c) 2016 The Inter Project Authors (https://github.com/rsms/inter)`） |
| `LICENSE-NotoSansSC-OFL.txt` | 4,388 | Noto Sans SC 的 SIL OFL 1.1 全文（上游 google/fonts `ofl/notosanssc/OFL.txt`，版权行：Copyright 2014-2021 Adobe，保留字体名 'Source'） |

