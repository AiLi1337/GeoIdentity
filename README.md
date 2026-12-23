# GeoIdentity - 多地区地址样本与合成测试身份

<p align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="GeoIdentity Logo" />
</p>

<p align="center">
  <strong>38 国地址支持（21 国内置住宅/插值 + 25 国可回溯 OSM / Overture 建筑门牌）</strong><br>
  个人资料为合成测试数据；地址不代表可投递、真实住户、房号或 AVS 认证
</p>

<p align="center">
  <a href="https://github.com/AiLi1337/GeoIdentity/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
  <a href="https://vuejs.org/"><img src="https://img.shields.io/badge/Vue-3.5-emerald.svg" alt="Vue 3"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.7-3178c6.svg" alt="TypeScript"></a>
  <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind-3.4-38bdf8.svg" alt="Tailwind CSS"></a>
  <a href="https://pages.cloudflare.com/"><img src="https://img.shields.io/badge/Deploy-Cloudflare%20Pages-f38020.svg" alt="Cloudflare Pages"></a>
</p>

---

🌐 **线上演示与正式访问**：[https://vllme.com/](https://vllme.com/) （备用镜像：[https://address.vllme.com/](https://address.vllme.com/)）

---

## 📸 项目界面预览 (Screenshots)

### 1. 身份与地址生成主控制台
![主界面概览与38国快速选择](docs/images/01-generator-overview-v2.png)

### 2. 地址样本与合成身份测试卡片
![地址样本与合成测试身份卡片](docs/images/02-identity-card-v2.png)

### 3. 全球地址样本监控视图
![全球矢量地图监控大盘](docs/images/03-world-map-monitor-v2.png)

### 4. 地址样本统计
![地址库方案明细与日更统计表格](docs/images/04-address-breakdown-table-v2.png)

---

## 🌟 核心特性

- **四类地址模式与当前覆盖统计（38 国/地区，963 处内置物理样本）**：
  界面按 **方案 A（街道门牌衍生）→ 方案 B（内置住宅样本）→ 方案 C（建筑样本）→ OSM / Overture 住宅建筑门牌** 排列，满足不同开发与测试场景：
  - **方案 A（街道门牌衍生）**：覆盖 21 国 `126` 条街道走廊，可按号段线性插值衍生 `100,182` 个独立门牌组合（插值门牌不保证实际存在）；
  - **方案 B（内置住宅样本）**：覆盖 21 国 `386` 处静态住宅样本（未核验投递与 AVS）；
  - **方案 C（建筑样本）**：覆盖全部 38 国 `577` 处物理建筑样本（含内置公寓样本，以及并入的 OSM `337` 处与 Overture `102` 处；NZ、PT、BE、AT、SE、FI、PL、HU、CZ、SK、SI、EE、LV、LT、HR、RO、TR 共 17 国仅提供 OSM 来源与方案 C）；
  - **OSM / Overture 住宅建筑门牌**：覆盖 `25` 国共 `439` 处可回溯公开住宅建筑门牌（OpenStreetMap `337` 处 + Overture Maps `102` 处，当前 Overture 发布版本 `2026-12-16.0`）。
- **严格同国兼容切换与筛选边界**：切换国家、州/省或免税筛选条件时，若当前模式在目标筛选下无可用候选，系统会在**同一国家内**自动切换至兼容模式并展示切换提示，同时置灰当前不可用的模式；若所有模式均无合法候选，则严格报错并保留当前条件，绝不跨国家回退或静默降级。
- **双公开数据源溯源与开放许可边界**：
  - **OpenStreetMap (ODbL)**：覆盖美国、中国香港、中国台湾、新西兰、土耳其及 15 个欧洲国家指定区域，每条记录附原始对象链接与来源元数据（`src/data/addresses/osmProvenance.json`）。香港邮编为空；部分缺少原始 `addr:postcode` 标签的 OSM 建筑（NZ/PT/BE/SE 共 22 处）保留空字符串与缺失状态标记，不伪造邮编。
  - **Overture Maps Foundation（开放许可白名单）**：覆盖法国、德国、西班牙、荷兰、卢森堡及美国德州指定区域，与 Overture 住宅建筑轮廓交叉核验；快照（`src/data/addresses/overtureResidential.json`）保留每条记录的 GERS ID、发布版本（`2026-12-16.0`）、上游数据集名称与开放许可标识，严格仅保留 `etalab-2.0`、`DL-DE-ZERO-2.0`、`DL-DE-BY-2.0`、`CC-BY-4.0`、`CC0-1.0`、`LicenseRef-Public-Domain-US` 等白名单许可，坚决拒绝 `LicenseRef-Proprietary` 等专有许可数据。
- **数据边界声明**：OpenStreetMap 与 Overture Maps 均为公开测绘数据；可回溯来源仅说明对应建筑门牌存在公开测绘记录，不代表具体房号、真实住户、产权、邮政可投递或 AVS 认证。所有合成身份与物理建筑没有任何居住关联。
- **国家旗帜资产许可**：界面国旗图标采用本地静态 SVG（来自 `lipis/flag-icons` `v7.6.0`，commit `0d8909b00aa8418802a5abf2afa82356b129a7ef`，MIT License，许可文本保留于 [`src/assets/flags/LICENSE`](src/assets/flags/LICENSE)）。
- 🌐 **基于 IP 的地址匹配生成与全球地址监控大盘**：
  - **基于 IP 生成**：内置「基于 IP」模式，支持一键检测客户端 IP 或手动输入目标 IP，通过多源地理定位共识自动匹配对应国家/地区的地址样本并生成测试身份；
  - **全球地址样本监控大盘**：提供交互式全球矢量地图与分国/分方案明细统计表，支持点击国家一键跳转至生成器。
- 🗺️ **三地图引擎与防“IP 送中”安全沙箱**：
  - 默认首选 **OpenStreetMap (OSM)**：国内免翻直连，建筑门牌无偏移，零送中风险；
  - 备选 **Bing Maps (必应地图)**：微软官方全球道路图与高分辨率卫星图；
  - **Google Maps 隔离门禁**：默认绝不发起静默请求，支持点击确认加载；生成新身份自动重新上锁 (Auto-Relock)；物理拦截浏览器 HTML5 定位回传，保护海外 VPS 原生 IP。
- 📦 **双行地址格式化输出**：
  - **Address Line 1**：所选模式的地址样本或插值门牌；仅 **OSM / Overture 住宅建筑门牌**（及方案 C 中对应条目）可核对公开来源对象或开放数据集元数据。
  - **Address Line 2**：OSM / Overture 来源条目保持空白，不虚构单元号；传统静态或衍生模式可能生成供排版测试的虚拟单元号。
  - **多行格式复制**：仅用于合规开发测试，不用于真实收件或付款验证。
- 🛠️ **全套生产力与离线体验**：
  - 单字段一键复制（带打勾动画与 Toast 反馈）与一键复制完整结构化测试档案。
  - 批量生成（5/10/20/50 条）与 **CSV / JSON 导出**（含 Address Mode、来源链接/元数据与 AVS 标注）。
  - 本地 LocalStorage 历史记录抽屉与星标收藏夹。
  - **PWA 支持**（基于 `vite-plugin-pwa`）：支持安装至桌面或移动端主屏幕，纯前端静态缓存即可离线秒开。
  - 深色 / 浅色模式自适应，中英双语国际化无缝切换。

---

## ⚡ 使用 Cloudflare 部署教程

本项目为纯静态 SPA（单页面应用），天生完美契合 **Cloudflare Pages** 全球边缘分发网络，具备全球极速访问、自动 HTTPS 证书、DDoS 防护和 100% 免费额度。

### Cloudflare Pages 直接部署

`address.vllme.com` 绑定到 `geo-identity` Pages 项目。该项目当前未连接 Git 提供商：只推送 GitHub 不会自动更新网站，必须运行下方的每日任务或手动上传构建产物。

手动发布（不要提交 `.env` 或 `dist`）：

```bash
# 1. 在本地克隆并进入项目目录
git clone https://github.com/AiLi1337/GeoIdentity.git
cd GeoIdentity

# 2. 安装项目依赖
npm install

# 3. 打包生成 dist
npm run build

# 4. 首次使用请登录 Cloudflare 账户 (会弹出浏览器授权)
npx wrangler login

# 5. 发布构建产物到 Cloudflare Pages
npx wrangler pages deploy dist --project-name geo-identity --branch main
```

部署完成后，终端会立即输出本次部署的生产预览链接。

---

### 绑定自定义域名 (Custom Domains)

想要使用自己的域名（如 `vllme.com` 或 `address.yourdomain.com`）：

1. 进入 Cloudflare Dashboard ➔ **Workers & Pages** ➔ 点击你的 Pages 项目；
2. 切换到 **自定义域 (Custom domains)** 选项卡；
3. 点击 **设置自定义域 (Set up a custom domain)**，输入你的域名并按提示一键完成 DNS 解析绑定；
4. Cloudflare 会在数分钟内自动完成全球 CDN 广播并签发免费的 SSL/TLS 证书。

---

### 开启每日地址库自动健康同步 (GitHub Actions)

项目仓库内已内置每日自动化调度工作流 [`.github/workflows/daily-address-sync.yml`](.github/workflows/daily-address-sync.yml)（运行环境为 **Node.js 22**）：
* **定时运行与前置校验**：计划每天 UTC 00:00（北京时间 08:00）运行（GitHub 定时任务可能存在延迟）；同步前自动运行 `scripts/verify_address_sync.ts` 与 `scripts/verify_sourced_addresses.ts` 校验规则、邮编格式与数据池一致性。
* **双源公开数据采样**：分别从 [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) 与 [Overture Maps Foundation](https://docs.overturemaps.org/attribution/#addresses)（当前发布版本 `2026-12-16.0`，按开放许可白名单过滤、拒绝 `LicenseRef-Proprietary` 并与 Overture 住宅建筑轮廓交叉核验）获取限定区域的公开住宅建筑门牌、原始邮编（香港为空；NZ/PT/BE/SE 缺少原标签时保留空字符串）、城市和坐标，排除无效、重复及酒店/宿舍/商业等非住宅用途，分别写入 `src/data/addresses/osmApartments.json` 与 `src/data/addresses/overtureResidential.json`，并同步更新 `src/data/addresses/metadata.json`。只代表公开测绘有住宅建筑门牌，**不保证可投递或通过 AVS**，不关联住户。
* **容错、重试与防降级机制**：
  * **Overpass 异常重试与安全保留快照**：多镜像轮询并在遇限流、超时或非 JSON 错误页时按退避策略重试；上游暂不可用时安全跳过本次同步，保留仓库快照与上次成功时间；响应格式错误或旧地址异常大量消失时任务失败，不覆盖快照。
  * **Overture 防降级连续性校验**：校验发布版本单调不降级（防止由 `2026-12-16.0` 等新版本回退至旧版本）、GERS ID 去重与各分区数量完整性；快照与元数据采用原子写入发布。
  * **无广告构建门禁**：CI 构建阶段对 `dist` 产物执行无广告门禁检查，防止意外引入第三方广告脚本或广告配置文件，确保公开站点保持纯粹、非商业的开源状态。
  * 页面展示的是已部署构建包内的数据快照，并非实时远程查询；页面刷新按钮仅校验本地字段和数量。
* **部署设置**：在 GitHub 仓库 Secrets 设置 `CLOUDFLARE_API_TOKEN`（对目标 Pages 项目有部署权限）与 `CLOUDFLARE_ACCOUNT_ID`，在 Variables 设置 `CF_PAGES_PROJECT`（当前为 `geo-identity`）。任务先校验并同步数据，有变化才提交 GitHub；定时运行每次都通过 `wrangler@4` 尝试部署已验证的快照，以便重试此前失败的发布。手动运行可通过 `deploy` 开关在地址无变化时部署。缺少部署配置时会在发布前失败。
* **数据许可**：同步的 OSM 数据受 [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/) 约束；Overture Maps 数据遵循各上游开放许可白名单（保留 GERS ID、发布版本、上游数据集与许可声明），使用或再分发时请保留归属与许可要求。原有静态地址库不由公开数据同步验证。

---

## 🚀 本地开发与测试

确保本地已安装 [Node.js](https://nodejs.org/) (推荐 **v20+ / v22+**，CI 工作流使用 Node.js 22)。

```bash
# 1. 安装依赖
npm install

# 2. 运行地址模式与核心功能测试
npm test

# 3. 运行同步逻辑与公开来源地址专项校验
npx tsx scripts/verify_address_sync.ts
npx tsx scripts/verify_sourced_addresses.ts

# 4. 运行每日全量地址库同步与元数据校验 (OSM + Overture)
npm run sync:addresses

# 5. 单独同步 Overture Maps 开放许可住宅地址快照
npm run sync:overture

# 6. 启动本地开发服务器 (支持 Vite HMR 热更新)
npm run dev

# 7. 构建生产代码 (TypeScript 校验 + Vite 打包)
npm run build

# 8. 本地预览生产构建产物
npm run preview
```

---

## 📄 开源协议 (License)

本项目为非商业开源项目，基于 [MIT License](LICENSE) 协议完全开源。欢迎 Star ⭐、Fork 与提交 Pull Request！

---

## ⚖️ 法律合规免责声明 (Disclaimer)

1. 本项目所生成的个人姓名、证件号码、虚拟银行卡号及联系电话等均为前端算法伪随机生成的**虚拟合成测试数据 (Synthetic Data)**，仅供合规软件开发、UI排版与表单校验测试使用。
2. 地址来源有别：OSM / Overture 住宅建筑门牌附可核对的原始对象链接或开放数据集溯源信息；其他地区包含未逐条核验的内置样本及街道插值，不能据此证明建筑存在或可以投递。所有地址均与合成身份没有居住、产权或收件关联。
3. 严禁将本项目用于任何金融欺诈、电信网络诈骗、冒用他人身份等违法犯罪行为。
