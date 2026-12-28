# 慢慢说 · Cloudflare 家庭版

给一位长辈写回忆、给家人读故事的中文网站。大字、大按钮，支持手机。写作者和家人使用不同密码。每篇回忆默认私密，可分享或收回，支持文字自动保存、分类、日期和一张原照片。家人通过登录查看已经分享的回忆和照片。

生产站点使用 **Cloudflare Workers + D1 + 私有 R2**。Windows 恢复版使用相同页面和逻辑，由 Node.js + SQLite 本地运行。两个版本使用共同的备份格式，恢复时可以重新设置两组密码。

## 在电脑上试用

安装 Node.js 24 或更新版本。PowerShell 中进入项目文件夹，复制一份设置模板：


```powershell
Copy-Item .env.example .dev.vars
notepad .dev.vars
```

填写 `AUTHOR_PASSWORD`、`FAMILY_PASSWORD`，各至少 4 字符且彼此不同。若要测试自动备份，再设置一串独立的、随机生成的至少 32 字符的 `BACKUP_TOKEN`。不要提交 `.dev.vars`。直接在本机运行独立版，无需 npm 安装：

```powershell
node --env-file=.dev.vars tools/local.mjs
```

浏览 [http://127.0.0.1:8788](http://127.0.0.1:8788/)。用无痕窗口切换到家人身份。独立版默认只监听本机，数据目录为 `.local`。要运行 Cloudflare 模拟版：

```powershell
npm install
npx wrangler d1 migrations apply manmanshuo --local
npx wrangler dev
```

Wrangler 的本地数据与 Node 独立版分开。

## 部署到自己的 Cloudflare 账号

创建私有 R2 存储桶时，留在 Standard 存储类。保持公开访问关闭。部署用 Wrangler 自动生成的 `workers.dev` 地址即可。自定义域名是可选项。

```powershell
npm install
npx wrangler login
npx wrangler d1 create manmanshuo
npx wrangler r2 bucket create manmanshuo-photos
```

将数据库 ID 填入 `wrangler.toml` 的 `database_id`，并检查存储桶名称与配置相符。运行：

```powershell
npx wrangler d1 migrations apply manmanshuo --remote
npx wrangler deploy
npx wrangler secret put AUTHOR_PASSWORD
npx wrangler secret put FAMILY_PASSWORD
npx wrangler secret put BACKUP_TOKEN
```

每条 secret 命令会交互式接收值。两组密码必须不同，每组至少 4 个字符。公网使用时建议设置更长的密码。令牌只用于读取备份接口，至少 32 字符且要和两组密码不同。网站使用 21 天登录会话，可退出。更换密码后若要立即撤销已有的登录会话，可以在 D1 控制台运行 `DELETE FROM sessions;`。

## 备份和恢复

### 手动下载

写作者登录，打开「我的回忆」→「备份回忆」。解压 ZIP 后双击 `index.html` 就能离线读。保留 `memories.json` 和 `photos` 文件夹供恢复使用。备份包含所有私密回忆，请放在只有你能访问的目录。浏览器下载将照片总大小限制为 120 MiB，较大的回忆录使用下面的磁盘备份。

### 自动备份到 Cloudflare 以外

在可信的 Windows 电脑上创建一个私有 JSON 配置文件，例如 `C:\FamilyBackupConfig\memoirs.json`。示例：

```json
{
  "origin": "https://你的站点.workers.dev",
  "token": "你在Cloudflare里设置的备份令牌",
  "folder": "D:/Private/ManManShuo-Backups"
}
```

目标可以是本机磁盘，也可以是这台电脑能够写入的私有同步文件夹。先手动运行一次：

```powershell
node tools/backup.mjs C:\FamilyBackupConfig\memoirs.json
```

成功会显示新备份文件夹，文件夹名含完成任务时使用的时间戳。每次新建一份，失败时清理未完成的临时目录。然后可登记 Windows 每日任务：

```powershell
.\tools\Install-DailyBackup.ps1 -Config C:\FamilyBackupConfig\memoirs.json -Time 20:00
```

任务使用当前 Windows 登录，电脑开机并登录时会运行。可以在任务计划程序查看运行结果，以最新备份文件夹确认最近成功时间。需要电脑关机时也运行，可把同一备份命令放到一台常开且独立于 Cloudflare 的机器上。每份都是完整备份，按家庭自己的保留需求定期整理旧版。命令不会主动删除已完成的旧备份。

照片以不可变标识保存，所以备份进行中，正在替换的照片不会与文章错配。以前被替换、移除的照片暂留在私有 R2 中，当前回忆和新备份不会引用这些文件。可在预留备份完成时间并核对引用后清理未引用对象。

### 完全离开 Cloudflare 的恢复演练

参数分别是解压后或自动备份生成的目录、一个**尚未存在**的恢复目录：

```powershell
node tools/local.mjs restore D:\Private\ManManShuo-Backups\ManManShuo-某次备份 C:\Private\memoirs-restored
node --env-file=.dev.vars tools/local.mjs C:\Private\memoirs-restored
```

打开 [http://127.0.0.1:8788](http://127.0.0.1:8788/)，确认文章、照片和分享状态。保存的备份不包含密码或登录会话。这个本机恢复流程无需 Cloudflare 账号。恢复后的服务默认只监听本机。若要重新开放给异地家人，可在新主机上运行同一程序，使用持久化的数据目录，在同一主机用 HTTPS 反向代理转发到本机端口。把环境变量 SITE_ORIGIN 设为公开网站的完整 HTTPS 根地址，反向代理需保留原始 Host。

## 开发验证

```powershell
npm test
```

测试使用临时 SQLite 和照片目录。覆盖身份、自动保存接口、并发版本冲突、私密照片、分享与收回、完整备份和独立恢复。产品数据不应放进源码仓库。


