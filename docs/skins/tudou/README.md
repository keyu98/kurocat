# 土豆 · 三花英短（DEV-155）

标准版的右键「外观与互动」→「角色外观」中选择 **🥔 土豆**。土豆沿用发财的哑光 3D 美术，支持打字、鼠标跟随、睡觉和摸头。土豆性格温顺，被摸只会眯眼、歪头蹭蹭，不会挥爪打人、亮爪或留下抓痕。旧设置、MCP 和 OBS 中的 `tudou` 均使用 3D；没有图形加速时显示渲染提示。

## 温顺的摸头反应

原生窗口光标和浏览器指针都进入相同的蹭蹭动作，保留呼噜声。土豆不参与挥爪抽签，即使原有设置保存了 100% 挥爪概率也只会蹭蹭；菜单隐藏土豆的挥爪概率选项。摸头会消除先前打字或演示产生的生气状态，持续抚摸时保持温顺。离开头部后动作自然收回，隐私模式暂停蹭蹭。

从正在挥爪的发财切换到土豆时，清除挥爪、抓痕和生气状态。共享概率设置保持不变，切回发财仍按原有概率执行左右挥爪。

![实际 3D 摸头蹭蹭动画](nuzzle.gif)

## 皮肤结构与制作流程

发财使用程序化 Three.js 几何与 GLSL 着色器，没有固定尺寸的 PNG 帧或动画图集。颜色和身份保存在 `src/assets/orange-white-longhair/skin.json`，前端 `src/catSkins.ts` 和 Rust `src-tauri/src/cats.rs` 分别注册；`src/longhair3d.ts` 负责连续头身、表情、耳朵和挥爪造型，`src/catEngine3d.ts` 驱动动作。

土豆采用相同结构：`src/assets/tudou/skin.json` 保存蓝灰、奶橘、白毛、深灰鼻头及金琥珀色眼睛。用户认可的目标是 `art-guide-v2.png`。保留这张图的原始字节，模型按其中的宽下颊、圆头顶、坐姿、双色高光眼睛、短胖前爪和卷尾重建，并把原图的柔和毛色映射到曲面。

头部曲面拓宽额头和下颊，压低头顶弧线；眼睛改为圆润比例，眼鼻间距和嘴线按图校准。白色下半脸绕到下巴并融入胸口，嘴套及嘴线共用连续脸面，小鼻头保留实体造型。躯干采用底部更饱满的梨形；前爪贴近并增加圆润趾端，后脚对应坐姿摆开。默认镜头仰角为 14°，正面及 30°侧面均与目标图对照；相机调整只作用于土豆。尾巴的控制点由两张视图中的对应中心线位置重建，圆头、前腿和趾端使用真实曲面法线。

`src/tudouReference3d.ts` 加载与原图字节相同的 `src/assets/tudou/reference.png`，使用 `reference-projection.json` 中校准的正面／侧面投影，将细腻毛色、额斑、白鼻梁及肩部色块绘制到头身曲面。投影使用模型静止坐标，转动相机、点头或睡眠时纹理跟随网格。眼睛、小鼻头及活动腿部区域屏蔽原图中的对应特征，避免重复五官；嘴部保留原图的奶白渐变和棕色 Y 形嘴线，直接绘制在连续脸面上。前腿与趾端另保存静止坐标，让纹理随打字变形。背部采用原照提取的程序化三花斑纹，材质保持暖色哑光。

换肤复用各自的模型几何并隐藏其余模型，避免重复创建或叠加显示。发财仍使用长毛模型；发财专版保持只有发财。

## 侧面鼻口修正

针对侧面嘴部过长的反馈，使用内置 imagegen 新生成 `art-guide-profile-v1.png`（1312×1199、8 位 RGBA、透明背景），完整提示词在 `art-prompt-profile-v1.txt`。输入依次为已认可的 `art-guide-v2.png`、实际发财侧面渲染以及土豆正脸原照。发财输入的原始快照保存为 `facai-profile-v1.png`，仅参考短鼻口与脸颊衔接；角色颜色和画风仍沿用已认可的土豆双视图。生成图的 SHA-256 为 `d7385d393878552cc76c8fa3ec9d2b966f0f0a3a42217ce0e8e2069be978b54d`。

模型据此缩短鼻口区域的深度：降低下巴、鼻梁及嘴套的前向鼓起，让两瓣嘴套变薄并嵌入脸颊。鼻头和嘴线继续从同一曲面计算位置，头部拾取曲面同步更新。正面的眼鼻横向位置、嘴套宽高、头身比例、花纹贴图与相机参数均沿用原有值；已认可的双视图及运行时参考图字节保持不变。此补充图作为侧面建模依据，未替换正面／30°材质投影。

## 嘴部单层轮廓与原图颜色

按最新反馈，删除独立的两瓣嘴套球、嘴套接触阴影环和管状嘴线，让嘴部与两颊共用一张连续曲面。直接沿用认可原图中的奶白渐变、柔和边缘和 Y 形嘴线，不再用大片椭圆遮罩盖掉这一区域。保留小实体鼻头，调整其宽高、位置和暖灰色；只清除原图的鼻头像素，防止出现两个鼻头。`alignTudouMuzzle` 将原图鼻头坐标注册到缩短后的实际脸面，局部投影参数跟随模型静止坐标，转头及睡眠时不随相机滑动。头身比例、眼睛、灰白外边界、尾巴及已认可参考图保持原有设计。

`muzzle-comparison.png` 上排正面、下排 30°，每排依次为原图／修改前／修改后／叠图。旧版来自 `8dde9d9`，保存在 `muzzle-before-front.png` 和 `muzzle-before-quarter.png`。对照仅按双眼中心做统一等比缩放与平移，没有局部拉伸。`muzzle-metrics.json` 记录局部 RGB 平均绝对误差与深色鼻口线的交并比；这些是局部测量，不是美术相似度百分比，也不表示已经达到像素级 100%。用放大图检查颜色、单一轮廓和嘴线，另看实际侧面及睡眠姿态。

`profile-comparison-v1.png` 从左至右为修改前 75°、修改后 75°、修改后严格 90°的实际 3D 渲染。修改前快照来自 `f6052bc`，保存在 `side-before-profile-v1.png`。另保留 75°及 90°真实睡眠截图，检查低头后的嘴部和头胸衔接；浏览器回归新增实际鼻头与下巴相对额头曲面的前伸量上限，防止正面正常而侧面再次变成长嘴。

## 眼下白弧与后脑勺衔接

原图的固定眼睛需要被遮住，才能显示会眨眼、转动和生气的动态眼睛。原先遮罩背后露出白色下颊，形成了额外的眼下白弧。现在让蓝灰毛色延续到眼睛遮罩底部，并去掉额外的眼周接触阴影圈，眼睛直接融入脸部毛色。

后脑勺与面部原本共用连续网格，法线检查没有几何断缝；分块感主要来自投影贴图的截断边缘和颈后白色断层。现在让面部参考贴图在进入后半球前平滑淡出，统一后半球蓝灰色的柔和明暗，并把白色嘴套限制在下颌前部，使侧脸、后脑勺和后颈自然衔接。眼睛及头身比例、短鼻深度和动作保持原有设计。

`eye-backing-comparison.png` 上排正面、下排 30°，每排依次为认可参考图／修改前／修改后。`nape-comparison.png` 为同一 75°镜头下后脑勺的修改前后近景。旧版来自 `7263616`，原始截图保存为 `eye-nape-before-front.png`、`eye-nape-before-quarter.png`、`eye-nape-before-side.png`；近景只做裁剪与等比缩放。另检查严格 90°、后侧面和真实睡眠姿态。浏览器回归直接取样两只眼睛下方的渲染像素，确认不再出现明亮白弧。

## 圆润下巴与脸身衔接

原来的下颊、喉部与后颈在同一高度接入躯干，侧面收缩过急，形成较深的颈部凹口。现在按环绕方向平滑调整接入高度：侧颊保留较低的圆弧，喉部与后颈在头部仍饱满的位置接入胸背；三次曲线分别匹配脸部和躯干的切线，点头变形也分布在更长的连接区。下巴和胸口仍共用一张连续网格，没有附加下巴球、嘴套层或轮廓线。

`chin-comparison.png` 上排正面、下排 30°，每排依次为认可参考图／修改前 `c580ffe`／当前模型／叠图。仅按双眼中心做统一等比缩放和平移，没有局部拉伸；修改前截图保存在 `chin-before-front.png`、`chin-before-quarter.png`。`chin-profile-comparison.png` 依次展示严格 90°站姿修改前后、真实睡眠修改前后，基线保存在 `chin-before-profile.png` 和 `chin-before-sleep-profile.png`。

`chin-metrics.json` 测量对齐后鼻部至下颊／肩部区域的左右轮廓平均偏差，图中眼距统一为 145 像素。正面由 6.69 像素到 6.64 像素，30°由 25.34 像素到 9.47 像素。局部轮廓仍有偏差，这些测量不代表美术相似度百分比或逐像素 100% 复刻。浏览器回归另检查实际外观网格的喉部没有向内凹折、下巴到胸口的相邻切线平滑，并保留短鼻和温顺蹭蹭检查。

制作顺序：原照及发财模型截图 → 上轮内置 imagegen 生成双视图 → 用户认可目标图 → 保留原图并测量比例 → 重建几何和曲面材质 → 固定姿态对齐原图与实际模型、生成叠图 → 检查转头、侧面、背面、睡眠与互动 → 构建并打开生产入口验证。

参考图中的平滑表面、暖色哑光材质和简化色块来自发财，三花特征来自土豆原照。应用中的角色为实时 3D 网格及曲面纹理，可转动和执行动作。发财的造型、相机及互动沿用原有实现，发财专版构建排除土豆的参考图资产。

## 美术文件与实际效果

- `reference-face-original.jpg`、`reference-body-original.jpg`：用户提供的原始照片。
- `art-guide-v2.png`：上轮内置 imagegen 生成、用户认可的 1774×887 RGBA 双视图，alpha 覆盖 0～255；完整提示词为 `art-prompt-v2.txt`。输入按顺序为发财 `../orange-white-longhair/preview.png`、`side.png` 和两张土豆原照。本轮保持该图不变，运行时参考图与其 SHA-256 一致。
- `art-guide.png` 与 `art-prompt.txt` 保留上一轮参考；该图毛发偏写实，本轮模型以 `art-guide-v2.png` 为依据。
- `reference-comparison.png`：上排正面、下排 30°侧面，各排依次为原图／实际模型／半透明叠图，等比缩放并按耳顶、脚底与鼻头水平位置对齐。没有对模型截图做局部拉伸；对照图用于人工检查轮廓、五官及毛色偏差。
- 其余模型 PNG 均为实际渲染器输出的 840×880 RGBA 透明截图。

![已认可的建模目标：左正面，右30度侧面](art-guide-v2.png)

![新增的侧面建模参考（内置 imagegen）](art-guide-profile-v1.png)

![侧面修正前后：旧75度、新75度、新90度](profile-comparison-v1.png)

![正面及30度侧面的原图、实际模型和叠图](reference-comparison.png)

![下巴至胸口：参考图、修改前、当前模型和叠图](chin-comparison.png)

![严格侧面及真实睡眠的脸身衔接修改前后](chin-profile-comparison.png)

![嘴部放大：原图、修改前、修改后及叠图](muzzle-comparison.png)

![眼下白弧修正：参考图、修改前、修改后](eye-backing-comparison.png)

![后脑勺与面部衔接的修改前后近景](nape-comparison.png)

![土豆正面](front.png)
![四分之三视角的头身与圆润体积](quarter.png)
![侧面与短尾巴](side.png)
![严格90度侧面](profile.png)
![蓝灰背部与奶橘斑](back.png)
![打字](typing.png)
![同侧面镜头下的睡眠姿态](sleep.png)
![严格90度睡眠侧面](sleep-profile.png)
![摸头蹭蹭的左倾姿态](nuzzle-left.png)
![摸头蹭蹭的右倾姿态](nuzzle-right.png)
![普通版构建产物中的 OBS 入口](production.png)

## 验证与复现

```bash
npm ci
npx playwright install chromium
npm run test:swat
npm run test:tudou:browser -- --portraits
npm run test:swat:browser
npm run preview:tudou:reference
npm run preview:tudou:muzzle
npm run preview:tudou:chin
npm run build
npm run build:facai
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml --features facai-only --lib
cargo build --locked --manifest-path src-tauri/Cargo.toml
```

浏览器检查自行启动并关闭 Vite，覆盖土豆的菜单名称、主窗口和 OBS 强制 3D、透明画布、图形加速不可用的提示、头部射线、持续蹭蹭和眯眼、0%／25%／100% 概率下始终不挥爪、没有愤怒或抓痕、隐私中断、65%／108 键盘选键，以及土豆／发财／小黑猫反复切换时的几何复用和模型可见性。检查从正在挥爪的发财切换到土豆，并在真实菜单中来回切换，确认挥爪选项随角色显示。`--portraits` 将截图写入已忽略的 `artifacts/tudou/`；`--capture` 输出土豆的蹭蹭帧序列，发财测试仍输出左右挥爪序列。可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定 Chromium。

已通过 44 项土豆浏览器检查（24 项温顺互动、13 项造型与换肤、7 项入口与菜单）、69 项发财浏览器回归、10 项挥爪逻辑单测，以及普通版／发财专版前端构建。土豆检查同时覆盖眼下像素没有白弧、鼻口／下巴深度、没有独立嘴套球或额外嘴线网格、转动相机时嘴部注册稳定，以及参考纹理加载和换肤后趾端正确隐藏。另通过 `vite preview` 加载普通版 `dist` 的 `obs.html?breed=tudou&mode=2d`：实际显示新版土豆 3D、成功加载参考材质，没有脚本或着色器错误，截图为上方的 `production.png`。

`preview:tudou:reference` 校验原图 SHA-256，使用固定姿态分别渲染正面和 30°侧面，输出对照图及轮廓／五官测量到 `artifacts/tudou/reference-match/`；输出投影参数为 `projection.json`。改变造型或固定镜头后，先检查对照结果，再更新 `src/assets/tudou/reference-projection.json` 并重建。测量用于定位差异，最终美术效果以原图／模型／叠图人工验收。

`preview:tudou:muzzle` 另外导出嘴部近景与局部测量到 `artifacts/tudou/muzzle-match/`。使用当前 3D 渲染器，固定姿态，以认可原图及保留的旧版截图作对照。

`preview:tudou:chin` 导出脸身衔接近景、局部轮廓测量和严格侧面／睡眠对照到 `artifacts/tudou/chin-match/`。校验认可原图字节，检查正面轮廓没有明显退步、30°局部偏差至少减半。浏览器截图和 WebGL 画布各自的像素密度会统一换算。

共享皮肤色值版本 `7263616` 已复验 Rust 普通版及 `facai-only` 模式库测试：各 25 项通过、1 项需要联网的更新检查按原设置忽略，0 失败；包括原生土豆目录注册与旧 2D 设置归一化验证。此前 Linux 原生构建及 `KuroCat --mcp` 启动检查也通过。后续眼下白弧、后脑勺和温顺摸头修正只涉及前端及浏览器验证，没有复跑 Rust 测试或重新打包 Windows／macOS 安装包。

原生窗口沿用现有透明与置顶配置。Linux 构建和浏览器渲染验证不替代 Windows／macOS 实机透明合成与置顶验证。
