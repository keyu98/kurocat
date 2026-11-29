# 土豆 · 三花英短（DEV-155）

标准版的右键「外观与互动」→「角色外观」中选择 **🥔 土豆**。土豆沿用发财的哑光 3D 美术和互动流程，支持打字、鼠标跟随、睡觉、摸头及左右随机挥爪、肉垫和屏幕抓痕。旧设置、MCP 和 OBS 中的 `tudou` 均使用 3D；没有图形加速时显示渲染提示。

## 皮肤结构与制作流程

发财使用程序化 Three.js 几何与 GLSL 着色器，没有固定尺寸的 PNG 帧或动画图集。颜色和身份保存在 `src/assets/orange-white-longhair/skin.json`，前端 `src/catSkins.ts` 和 Rust `src-tauri/src/cats.rs` 分别注册；`src/longhair3d.ts` 负责连续头身、表情、耳朵和挥爪造型，`src/catEngine3d.ts` 驱动动作。

土豆采用相同结构：`src/assets/tudou/skin.json` 保存蓝灰、奶橘、白毛、黑鼻头及金琥珀色眼睛。本轮先根据发财的实际模型截图和两张土豆原照生成 `art-guide-v2.png`，再复刻其中的宽下颊、低圆头顶、紧凑坐姿、双色高光眼睛、短胖前爪及上卷粗尾。

头部曲面在下颊增宽，头部下沉到肩膀内；抬高并收近眼鼻，白色下半脸沿脸颊绕到下巴，再融入胸口。嘴套使用两瓣实体曲面，鼻头和嘴线贴合嘴套表面，随头部一起转动。躯干改为低髋梨形，前腿从胸口内部伸出、前爪收拢，后脚贴近身体；短毛轮廓、圆耳与细胡须保留英短特征。蓝灰粗尾有圆头，分别适配休息、睡眠和生气动作。

三花着色器分别绘制中央小橘额斑、非对称白鼻梁、白嘴套、白胸腹，以及蓝灰背部和不规则奶橘斑。统一的柔和主光与补光覆盖头部、白胸腹、四肢、尾巴和肉垫，蓝灰毛与白毛分别保留明暗层次，表现头、下巴和肚子的立体体积。斑纹在角色局部坐标中绘制，随头部和身体转动，不会作为平面贴片悬浮。

换肤复用各自的模型几何并隐藏其余模型，避免重复创建或叠加显示。发财仍使用长毛模型；发财专版保持只有发财。

制作顺序：检查两张原始照片 → 读取发财的实际 3D 正面与侧面截图 → 使用内置 imagegen 生成同风格的双视图参考 → 对照参考修改实际几何、面纹与材质 → 在同一镜头下检查发财与土豆，以及土豆正面、侧面、背面、睡眠与互动 → 构建并打开生产入口验证。

参考图中的平滑表面、暖色哑光材质和简化色块来自发财，灰白三花分布、额头小奶橘斑、非对称白鼻梁与黑鼻来自土豆原照。参考图仅用于建模，应用中的角色仍是实时 3D，能转动及执行动作。

## 美术文件与实际效果

- `reference-face-original.jpg`、`reference-body-original.jpg`：用户提供的原始照片。
- `art-guide-v2.png`：本轮内置 imagegen 生成的 1774×887 正面／30°侧面双视图参考，透明 RGBA，已读取并验证 alpha 覆盖 0～255；完整提示词保存在 `art-prompt-v2.txt`。输入按顺序为发财 `../orange-white-longhair/preview.png`、`side.png` 和两张土豆原照。前两张只决定美术风格，后两张决定土豆的身份特征。
- `art-guide.png` 与 `art-prompt.txt` 保留上一轮参考；该图毛发偏写实，本轮模型以 `art-guide-v2.png` 为依据。
- 以下 PNG 均为实际 3D 渲染器输出的 840×880 RGBA 透明截图。

![本轮先生成的同风格建模参考：左正面，右30度侧面](art-guide-v2.png)

![同镜头下的发财实际模型](facai-front.png)

![土豆正面](front.png)
![四分之三视角的头身与圆润体积](quarter.png)
![侧面与短尾巴](side.png)
![蓝灰背部与奶橘斑](back.png)
![打字](typing.png)
![同侧面镜头下的睡眠姿态](sleep.png)
![右爪挥动](swat-right.png)
![左爪挥动](swat-left.png)
![普通版构建产物中的 OBS 入口](production.png)

## 验证与复现

```bash
npm ci
npx playwright install chromium
npm run test:swat
npm run test:tudou:browser -- --portraits
npm run test:swat:browser
npm run build
npm run build:facai
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml --features facai-only --lib
cargo build --locked --manifest-path src-tauri/Cargo.toml
```

浏览器检查自行启动并关闭 Vite，覆盖土豆的菜单名称、主窗口和 OBS 强制 3D、透明画布、图形加速不可用的提示、头部射线、左右挥爪、肉垫、抓痕、隐私中断、65%／108 键盘选键，以及土豆／发财／小黑猫反复切换时的几何复用和模型可见性。`--portraits` 将截图写入已忽略的 `artifacts/tudou/`；`--capture` 还可输出完整左右挥爪序列。可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定 Chromium。

已通过 10 项挥爪逻辑单测、72 项土豆浏览器检查和 68 项发财浏览器回归，以及普通版／发财专版前端构建。另通过 `vite preview` 加载普通版 `dist` 的 `obs.html?breed=tudou&mode=2d`：实际显示土豆 3D，没有脚本或着色器错误，截图为上方的 `production.png`。

Rust 普通版及 `facai-only` 模式测试均通过 25 项，各有 1 项需要联网的更新检查按原设置忽略，0 失败；包括原生土豆目录注册与旧 2D 设置归一化验证。Linux 原生构建成功，并实际启动生成的 `KuroCat --mcp`，通过 `list_cats` 确认土豆的内置注册和显示名。

原生窗口沿用现有透明与置顶配置。Linux 构建和浏览器渲染验证不替代 Windows／macOS 实机透明合成与置顶验证。
