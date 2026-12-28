# 《慢慢说》Cloudflare 部署说明

适用对象：为一个家庭部署独立的家庭回忆录网站，并让该家庭自行承担 Cloudflare 和 DeepSeek 费用。

## 一、部署原则

一个 GitHub 仓库可以复用代码。每个家庭建议使用独立的 Cloudflare Account、Worker、D1、R2、登录密码和 DeepSeek Project。这样数据、照片、密钥和账单彼此隔离。

## 二、部署前准备

- 一个由该家庭自己注册的 Cloudflare 账号
- 一个 DeepSeek 账号和属于该家庭的 Project
- GitHub 仓库访问权限：yulan-studio/family
- 一个域名或子域名，也可以先使用 workers.dev 地址

## 三、创建 Cloudflare 账号和账单设置

1. 打开 https://dash.cloudflare.com/ 并注册或登录。
2. 在 Cloudflare 的 Billing 页面添加该家庭自己的付款方式。
3. 确认付款方式添加成功。

Cloudflare 的 Workers、D1 和 R2 费用会计入这个 Cloudflare Account。不要让家庭把信用卡信息发给部署人员，应由家庭自己在 Cloudflare 官方账单页面填写。

## 四、创建 Worker 并连接 GitHub

1. 进入 Workers & Pages，选择 Create application。
2. 选择 Import a repository，连接 GitHub，并授权访问 yulan-studio/family。
3. 选择仓库并创建新的 Worker。每个家庭使用独立名称，例如 `manmanshuo-family-a`。
4. Production branch 选择 `main`。
5. Root directory 填写 `ManManShuo`。
6. Build command 留空。
7. Deploy command 填写 `npx wrangler deploy`。
8. 保存并触发第一次部署。

如果 Cloudflare 连接的是仓库根目录，必须将 Root directory 设置为 `ManManShuo`。

## 五、创建 D1 和 R2

每个家庭分别创建自己的 D1 和 R2，不要共用其他家庭的数据库或照片存储桶。

1. 在 Workers & Pages 的 D1 创建数据库，例如 `manmanshuo-family-a-db`。
2. 在 R2 创建存储桶，例如 `manmanshuo-family-a-photos`。
3. 记录 D1 的 `database_id`。
4. 在项目的 `wrangler.toml` 中填写新的数据库和存储桶配置。
5. 重新部署 Worker。

配置示例：

```toml
[[d1_databases]]
binding = "DB"
database_name = "manmanshuo-family-a-db"
database_id = "这里填写新的 database_id"
migrations_dir = "migrations"

[[r2_buckets]]
binding = "PHOTOS"
bucket_name = "manmanshuo-family-a-photos"
```

## 六、初始化 D1

在项目目录 `ManManShuo` 中运行，先确认 `wrangler.toml` 使用的是这个家庭自己的 database_id：

```powershell
npx wrangler d1 migrations apply manmanshuo-family-a-db --remote
```

## 七、设置登录密码

进入 Worker 的 Settings、Variables and Secrets，添加两个 Secret：

```text
AUTHOR_PASSWORD    写作者使用的密码
FAMILY_PASSWORD    家人阅读使用的密码
```

两组密码必须不同，每组至少 4 个字符。公网使用时建议设置更长、难以猜到的密码。保存后确认最新版本状态为 Ready，生产流量为 100%。

## 八、配置 DeepSeek

1. 在 https://platform.deepseek.com/ 创建该家庭自己的 Project。
2. 在 Project 中创建 API Key。
3. 进入 Cloudflare Worker 的 Settings、Variables and Secrets。
4. 添加 Secret，名称必须是 `DEEPSEEK_API_KEY`。
5. 将 DeepSeek API Key 粘贴到 Secret value 中并保存。
6. 确认类型是 Secret，而不是公开变量。

不要把 API Key 写入前端代码、提交到 GitHub 或发到聊天中。每个家庭的 DeepSeek Project 和 API Key 建议独立管理。

## 九、验证部署

1. 打开 Worker 的 workers.dev 地址或自定义域名。
2. 打开 `/login`，确认登录页可以显示。
3. 使用写作者身份登录。
4. 进入写回忆页面，输入一小段文字。
5. 点击“AI 整理和润色”。
6. 确认结果只是预览，点击“采用这个结果”后才进入编辑框。
7. 点击“保存”后才写入 D1。

## 十、常见问题

### AI 暂时没有回应

通常是 DeepSeek 余额为零、API Key 无效、Secret 名称错误，或生产 Worker 尚未读取到 Secret。先检查余额和 `DEEPSEEK_API_KEY` 名称。

### 回忆录还没有设置好

检查 `AUTHOR_PASSWORD` 和 `FAMILY_PASSWORD` 是否存在、是否至少 4 个字符、是否彼此不同。

### GitHub 已更新但线上没变

检查 Cloudflare 的 GitHub 连接、Production branch 是否为 `main`、Root directory 是否为 `ManManShuo`，以及最新构建是否 Ready。

### 照片上传失败

当前程序允许 JPG、PNG、WebP，单张最多 8 MB。HEIC 可能无法上传，可以先转成 JPG。

### 多个家庭是否共用一个数据库

不建议。当前程序按单家庭设计，最好每个家庭一个 Worker、D1 和 R2。

## 十一、费用和责任边界

Cloudflare 和 DeepSeek 是两套独立账单。Cloudflare 的 Worker、D1、R2 费用计入 Cloudflare Account，DeepSeek 的文字整理费用计入 DeepSeek Project。R2 费用主要与实际存储量和请求量有关，设置 8 MB 上传上限不等于每张照片都会占用 8 MB。

官方链接：

- Cloudflare 账单：https://developers.cloudflare.com/billing/get-started/create-billing-profile/
- Cloudflare R2 价格：https://developers.cloudflare.com/r2/pricing/
- DeepSeek API 价格：https://api-docs.deepseek.com/quick_start/pricing/

## 十二、推荐账户结构

```text
GitHub：yulan-studio/family（所有家庭共用代码）

家庭 A：Cloudflare Account A + Worker A + D1 A + R2 A + DeepSeek Project A
家庭 B：Cloudflare Account B + Worker B + D1 B + R2 B + DeepSeek Project B
```

代码统一维护，数据、密码、照片和账单分别隔离。

