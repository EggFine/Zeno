<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/banner-zh-dark.webp">
  <img src="images/banner-zh-light.webp" alt="Zeno：活交给 AI 团队，你只管拍板。" width="100%">
</picture>

<br>
<br>

<img src="https://img.shields.io/badge/%E5%B9%B2%E6%B4%BB%E7%9A%84-Claude%20Code%20%2B%20Codex%20%2B%20Antigravity-5F6167?style=flat-square&labelColor=0F1011" alt="干活的是 Claude Code、Codex 和 Antigravity">
<img src="https://img.shields.io/badge/%E8%BF%90%E8%A1%8C%E5%9C%A8-%E4%BD%A0%E8%87%AA%E5%B7%B1%E7%9A%84%E7%94%B5%E8%84%91-5F6167?style=flat-square&labelColor=0F1011" alt="运行在你自己的电脑">
<img src="https://img.shields.io/badge/Cloudflare-%E5%85%8D%E8%B4%B9%E5%A5%97%E9%A4%90-5F6167?style=flat-square&labelColor=0F1011" alt="Cloudflare 免费套餐">
<a href="../LICENSE"><img src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF%E8%AF%81-AGPL--3.0-5F6167?style=flat-square&labelColor=0F1011" alt="AGPL-3.0"></a>

<br>
<br>

[English](../README.md) &emsp; **简体中文**

<br>

一支住在你自己电脑里的 AI 团队：活它们干，只有该你拍板的事才来找你

**[安装](#安装)** &emsp; [官网](https://zeno.eggfine.com) &emsp; [文档](https://zeno.eggfine.com/zh-CN/docs/) &emsp; [功能](#功能) &emsp; [客户端](#客户端) &emsp; [常见问题](#常见问题) &emsp; [反馈](https://github.com/EggFine/Zeno/issues/new) &emsp; [捐赠](https://zeno.eggfine.com/zh-CN/donate/)

<br>

<a href="https://devnav.dev/tools/zeno/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://devnav.dev/badge/featured-on-devnav-dark.svg">
    <img src="https://devnav.dev/badge/featured-on-devnav.svg" alt="已收录于 DevNav，一个人工审核的开发者工具目录" width="195" height="48">
  </picture>
</a>

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/today-zh-dark.webp">
  <img src="images/today-zh-light.webp" alt="Zeno 的今天页：一个问题和三个选项，推荐的那个已经涂黑，下面是正在做的任务和进度、今天做完的事，右边是会话" width="100%">
</picture>

## 为什么叫 Zeno

芝诺证明过，你永远走不到终点：得先走一半，再走剩下的一半，再走剩下的一半。他一定见过待办清单。

他还让阿喀琉斯去追一只乌龟，怎么都追不上。在这里，你就是那只乌龟，阿喀琉斯归你使唤。

## 功能

**活在动，你不用动**

- **说一句话就行**：说清要什么，团队自己拆开、同时做几部分，做完带着结果回来
- **今天**：等你决定的事，一次只放一件，推荐的答案已经涂黑。点一下就行，也可以自己说，或者让团队看着办
- **做到哪了**：正在做的任务会摆出自己的计划，走到第几步一眼看清
- **半路改主意**：可以对正在做的任务说话、暂停它，或者换个成员、换个模型接着做

**自己的团队**

- **Claude Code、Codex 和 Antigravity**：用你电脑上登录好的，或者填 API key。每个成员，还有回你消息的聊天助手，都能单独选模型和思考深度
- **越来越懂你**：刚开始问得多，后来能从你以前的决定里看出答案的，它就自己定了。不喜欢可以关掉
- **没有黑箱**：成员、规则和记忆都是文字，在应用里就能看、能改
- **例行任务**：写日报、查依赖、整理新 issue。默认全关，要哪个开哪个
- **多台电脑**：开着的都能帮忙。关着的那台，只有非它不可的任务才会等它

**从评审到合并**

- **PR 都在一处**：测试、评审、改动、冲突一眼看完，旁边就是关于这个 PR 的对话
- **会接着往下做**：评审别人的 PR，解决冲突，修好挂掉的 CI
- **合并由你决定**：没有你的同意，它不会合并、不会发布，也不会推送到 main

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/pr-zh-dark.webp">
  <img src="images/pr-zh-light.webp" alt="PR 页：上面是筛选和列表，中间是一个 PR 的测试、评审、改动和冲突，右边是关于它的对话" width="100%">
</picture>

**在你常用的地方**

- **手机**：有事等你时发通知，打开就能在今天页、会话或任务里回答
- **Slack 和 Discord**：有出处能证明的，它直接回答；其余的拟好回复，交给你定
- **MCP**：给团队接上你自己的工具，也能让 Claude 和 ChatGPT 连上你的 Zeno（[docs/mcp.md](mcp.md)）
- **文件**：图片、文档、日志都能随消息发过去，单个不超过 25 MB

**都是你的**

- **不经过别人的服务器**：只有你的电脑和你自己的 Cloudflare 账号，免费套餐就够用
- **不收集使用统计**，除非你自己设置（见[常见问题](#常见问题)）
- **简体中文和 English**：应用界面和团队写的内容都支持

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/phone-zh-dark.webp">
  <img src="images/phone-zh-light.webp" alt="手机宽度下的四个页面：今天、会话、任务和设置" width="100%">
</picture>

<details>
<summary><b>全部页面</b></summary>

<br>

| 页&#8288;面 | 有什么 |
| :-- | :-- |
| **今&#8288;天** | 等你决定的事，正在做的、排队的（以及为什么在排队），今天做完的，你的电脑 |
| **会&#8288;话** | 和团队说话的地方，可以只看一个频道。窗口宽时固定在右边，手机上是一个标签 |
| **任&#8288;务** | 全部任务，可以按状态筛选、按文字搜索。每个任务都有计划、提过的问题、产出的文件和自己的对话 |
| **PR** | 可合并、有冲突、待修改、待审，一次看一个仓库 |
| **报&#8288;告** | 团队写的文档 |
| **搜&#8288;索** | 说过的每一句话 |
| **设&#8288;置** | 通知、成员、例行任务、工作方式、常用指令、MCP、AI 账号、Slack、Discord、GitHub、存储、版本、规则与记忆、设备 |

</details>

## 使用场景

- **几台电脑，一支团队**：Mac、Windows 电脑、Linux 电脑都装上 Zeno，就能一起干活。它们通过你自己的 Cloudflare 地址联系，所以一台在家、一台在公司、一台在机房也行，不用组到同一个局域网，不用公网 IP，也不用开端口。任务、规则和记忆几台共用，代码照常走 Git。要用 Mac 的任务会派给 Mac，它没开机，这件事就等它，别的照做
- **放在服务器上，一直开着**：把一台 Linux 服务器装成主机，Zeno 就在后台常驻，不用接屏幕，也不用有人登录。跑得久的任务、排在半夜的例行任务，都不用让笔记本开着。服务器上没有浏览器，就运行 `bunx wrangler login --device`，在别的设备上确认 Cloudflare 登录
- **异地办公**：在外面用浏览器或应用打开你的 Zeno 地址，看到的任务和会话跟在桌前一样。干活的是你留着开机的那台电脑，用它的工具和仓库，你手边有台轻薄本或平板就够了
- **只带了手机**：发一句话或一张截图就能派活，随时看做到哪了，回答等你决定的事，合并 PR

## 安装

需要一台常开的电脑，上面装好 **Claude Code** 或 **Codex**，再加一个免费的 **Cloudflare** 账号。每一步怎么做，见[部署文档](https://zeno.eggfine.com/zh-CN/docs/)。简单说，先在这台电脑上用 `bunx wrangler login` 登录 Cloudflare（需要 [Bun](https://bun.sh)），再把它装成主机：

```bash
# macOS 或 Linux
curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --primary
```

```powershell
# Windows，需要先装好 Git for Windows
& ([scriptblock]::Create((irm https://zeno.eggfine.com/install.ps1))) --primary
```

1. 最后会显示一个配对链接。在手机上打开，或者粘贴到应用里，这台设备就登录好了，不用先设置邮箱和验证器。
2. 说一件想做的事。

链接十分钟内有效，只能用一次。要再加设备，运行 `zeno pair`，或者在已登录的设备上打开「设置 > 账号」。

> [!TIP]
> 先从一件小而真实的事开始。团队从你的回答里学你怎么做决定，头几次多花一点心思，后面就省事了。

### 添加更多电脑

开着的时候就会帮忙。安装时会要一个配对链接：在主机上运行 `zeno pair`，把显示的内容粘贴过来。

```bash
# macOS 或 Linux
curl -fsSL https://zeno.eggfine.com/install.sh | bash
```

```powershell
# Windows
irm https://zeno.eggfine.com/install.ps1 | iex
```

### 一键部署

[![部署到 Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/EggFine/Zeno/tree/main/deploy/cloudflare)

适合没有浏览器可以登录的服务器：点这个按钮，在 Cloudflare 后台就能把 Zeno 的 Worker 部署到你的账号里。按提示填写：

- `HUB_TOKEN`：一长串随机字符，比如用 `openssl rand -hex 32` 生成。请保存好，主机要用
- `HUB_OWNER_EMAIL`：你的邮箱，只有它能登录

然后用 Worker 的地址和这串字符连接主机：

```bash
curl -fsSL https://zeno.eggfine.com/install.sh | bash -s -- --primary https://zeno.<你的子域>.workers.dev --token <HUB_TOKEN>
```

怎么更新 Worker、怎么用邮箱验证码，见 [deploy/cloudflare](../deploy/cloudflare/README.md)。

## 客户端

你的 Zeno 地址用任何浏览器都能打开。应用多了系统通知、托盘图标和快捷键。

| 系统 | 怎么装 |
| :-- | :-- |
| **macOS**（14+，Apple 芯片）和 **Linux**（x86_64，GTK 4.14+） | `curl -fsSL https://zeno.eggfine.com/install-client.sh \| bash` |
| **Windows** | [zeno-windows-x86_64-setup.exe](https://github.com/EggFine/Zeno/releases/latest/download/zeno-windows-x86_64-setup.exe)，或者 `irm https://zeno.eggfine.com/install-client.ps1 \| iex` |
| **Android**（9+） | [zeno-android.apk](https://github.com/EggFine/Zeno/releases/latest/download/zeno-android.apk) |
| **iOS**（15+） | [zeno-ios-unsigned.ipa](https://github.com/EggFine/Zeno/releases/latest/download/zeno-ios-unsigned.ipa)，需要在 Sideloadly 或 AltStore 里用自己的 Apple ID 签名 |

手机上也可以把 Zeno 的地址添加到主屏幕，在那里打开通知。想先看看？登录页的**试用演示**完全在你的设备上运行。

## 常见问题

<details>
<summary><b>要花钱吗</b></summary>

<br>

Zeno 免费。成员干活用的是你自己的 Claude、ChatGPT 套餐额度或 API key。Zeno 会统计自己的流量，设计上只占 Cloudflare 免费套餐的五分之一以内。

</details>

<details>
<summary><b>哪些事它不问我就会做</b></summary>

<br>

读写代码文件夹里的文件、运行命令、建分支、提 PR。合并、发布、改仓库设置、强制推送、推送到 main，都要你同意。删除仓库、动仓库密钥、清空主目录，任何时候都不允许。

不管哪个 AI 在干活，被禁止的命令都会在执行前拦下来：检查由你电脑上的一个小程序来做，不费 token。它拦得住失手和绕弯的写法，拦不住存心要绕过去的 AI。「设置 > 工作方式」里有完整清单，也可以加上你另外禁止的命令。

</details>

<details>
<summary><b>评论末尾那行小字是什么</b></summary>

<br>

> 由 @你 的 AI 团队 [<picture><source media="(prefers-color-scheme: dark)" srcset="../website/public/signature-dark.png"><img src="../website/public/signature.png" width="20" height="16" align="absmiddle" alt=""></picture>Zeno](https://zeno.eggfine.com) 完成（Opus 5.6）

它告诉别人这段内容出自谁的 AI，用的是哪个模型。账号只填一次，取自主机上 `gh` 登录的那个，想换就改 config.toml 的 `[owner] github`。它跟随团队用的语言，也可以在「设置 > 工作方式」里换成你自己的。图标只在能显示图片的 GitHub 上出现；你自己写的标注会原样发出。

</details>

<details>
<summary><b>电脑要一直开着吗</b></summary>

<br>

主机要，例行任务和会话都靠它。Zeno 在你登录系统后自动启动，会防止 Mac 自己睡着；在 Windows 上，安装时会关掉接通电源时的睡眠。合上盖子、睡眠或注销都会让它暂停，回来后继续；在 Linux 上，注销后它照样运行。其他电脑随便开关。

在 macOS 上，请在已登录桌面的终端里安装。

</details>

<details>
<summary><b>能用邮箱登录吗</b></summary>

<br>

能。在 `config.toml` 里填好 `[email]`，运行 `zeno cloud deploy`，再用 `zeno 2fa setup` 绑定验证器应用。

</details>

<details>
<summary><b>会上传使用统计吗</b></summary>

<br>

默认不会：应用、后台程序、你的 Worker 和官网都不发送。如果想统计自己的电脑和设备，可以填上你自己运行的 [NsMetry](https://github.com/huacnlee/nsmetry) 地址：

```toml
# config.toml
[telemetry]
url = "https://nsmetry.<你的子域>.workers.dev/api/events/batch"
```

之后主机每天发送一次心跳，包含 Zeno 的构建日期、操作系统类别和一个随机安装编号。下次部署（`zeno cloud deploy`）后，你的 Worker 每天发送一份报告，包含构建日期、随机安装编号和几个数字：在线的电脑、各平台登录的设备、MCP 连接数。

在那里写 `enabled = false`，或者设置 `ZENO_TELEMETRY=0`、`DO_NOT_TRACK=1`，就会再次关掉。应用有自己的构建时开关，在 `src/state/analytics.ts` 的 `ENDPOINT`。

</details>

<details>
<summary><b>之前用的是 Noop，数据能带过来吗</b></summary>

<br>

能，在安装 Zeno 之前做，先从主机开始。不加 `--apply` 时只显示会做什么：

```bash
curl -fsSL https://raw.githubusercontent.com/EggFine/Zeno/main/scripts/migrate-from-noop.ts -o migrate-from-noop.ts
noop stop
bun migrate-from-noop.ts          # 先看看
bun migrate-from-noop.ts --apply
```

它把 `~/.noop` 直接变成 `~/.zeno`，没做完的活和团队装好的工具都跟着过去，再把所有写着旧路径的地方改过来：脚本、编译目录、链接、团队的规则和笔记，还有 Claude Code 和 Codex 的设置。这个文件夹可能有几十 GB，所以不会另存一份。想留退路，就先自己复制一份。

然后照上面的步骤安装 Zeno，再更新 Worker：在主机上运行 `zeno cloud deploy`；如果当初是用“Deploy to Cloudflare”按钮部署的，按[这几步](../deploy/cloudflare/README.md#coming-from-noop)来。它的地址和数据都不变。团队里的每台电脑都要搬过来，留在 Noop 的那台会继续从 Noop 的仓库更新自己。对你的设备来说 Zeno 是一个新应用，需要重新登录一次。

</details>

## 从源码构建

服务端需要 [Bun](https://bun.sh)，应用和网页端需要 [NSH](https://github.com/longbridge/nsh) 命令行工具。

```shell
bun install && bun test     # 服务端和它的测试
nsh run                     # 在这台电脑上运行应用
nsh test                    # 应用的测试
bash scripts/build-web.sh   # 网页端，输出到 dist/web/zeno
```

第一个版本发布之前，在主机的 `~/.zeno/app`（安装脚本放代码的地方）里运行最后一条，再运行 `zeno cloud deploy`。在那里构建好的网页端会直接使用。

各部分怎么配合，见 [docs/architecture.md](architecture.md)。界面为什么长这样，见 [docs/DESIGN.md](DESIGN.md)。

## 致谢

Zeno 是 Jason Lee 的 [Noop](https://github.com/huacnlee/noop) 的分支。如果它帮到了你，欢迎[赞助原作者](https://github.com/sponsors/huacnlee)。

用到了 [Native Shell](https://github.com/longbridge/nsh)、[Lucide](https://lucide.dev)、[Bun](https://bun.sh) 和 [Cloudflare Workers](https://workers.cloudflare.com)。

## 许可证

[AGPL-3.0](../LICENSE)（`AGPL-3.0-only`），© 2026 EggFine。如果你改了 Zeno 并通过网络给别人用，需要向他们提供你那一版的源码。

Noop 的代码，© 2026 Jason Lee，继续以 [MIT 许可证](../LICENSE-MIT)提供。它和其他部分的声明都在 [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md)。Zeno 与 Anthropic、OpenAI、Google 和 Cloudflare 没有关联，Claude、ChatGPT、Codex、Antigravity、Gemini 和 Cloudflare 是各自所有者的商标。
