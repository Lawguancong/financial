---
name: production-build-deploy
description: 维护前端生产构建与环境地址（.env.production、build:prod）、Nginx 同域 /api 反代与 HTTPS（luoguancong.online）、本地/生产环境切换、排查生产产物接口地址错误时使用；不用于普通页面功能开发或策略计算
---

# 生产构建与环境配置

## 触发场景

- 修改生产后端地址、域名或部署机器
- 新增或调整生产构建命令 `build:prod`
- 构建生产 `dist`、上传服务器前检查接口地址
- 配置或排查 Nginx 同域 `/api` 反向代理、HTTPS 证书
- 排查「生产页面接口请求到 127.0.0.1 / undefined」问题

## 环境变量文件

| 文件 | 加载模式 | `VITE_API_PORT` | 用途 |
|---|---|---|---|
| `Front-End/.env.aktools` | `--mode aktools` | `http://127.0.0.1:6670` | 本地开发（`npm run dev`） |
| `Front-End/.env.akshare` | `--mode akshare` | `http://127.0.0.1:6680` | 本地自研 Flask 模式 |
| `Front-End/.env.production` | `production` | `''`（空字符串） | 生产构建，同域 `/api` 由 Nginx 反代 |

生产配置：

```bash
VITE_API_PORT=''
VITE_API_API_TYPE='aktools'
```

- 空字符串表示 axios `baseURL` 为空，浏览器请求当前域名下的 `/api/...`。
- 生产环境**不要**填 `http://127.0.0.1:6670`：远程用户会请求自己电脑的 6670。
- 生产环境**不要**填 `http://119.29.247.35:6670`：HTTPS 页面会被浏览器按混合内容拦截，且绕过 Nginx。
- 该文件必须存在。缺失时 `import.meta.env.VITE_API_PORT` 为 `undefined`，会被编译成字符串 `"undefined"`，请求路径变成 `/xxx/undefined/api/...`（历史事故）。
- `VITE_API_API_TYPE` 控制 `Front-End/src/utils/akshareApi.ts` 的接口路径分支。

## 命令

根目录：

```bash
npm run build:prod
```

实际执行链：

```text
根 package.json: cd Front-End && npm run build:prod
Front-End/package.json: vite build --mode production
产物目录: Front-End/dist
```

本地开发仍使用：

```bash
npm run dev   # .env.aktools → 127.0.0.1:6670
```

## Nginx 同域反代与 HTTPS

配置文件：`Back-End/nginx.conf`

- 域名：`luoguancong.online` → `119.29.247.35`
- 80 端口：可选 ACME 验证 + 301 跳转 HTTPS
- 443 端口：静态站点 `root /var/www/dist` + `/api/` 反代
- 反代目标：`proxy_pass http://127.0.0.1:6670;`（末尾不加 `/`，保留 `/api` 前缀）
- 后端只监听本机：`aktools --host 127.0.0.1 --port 6670`
- 证书目录：`/etc/nginx/ssl/luoguancong.online/`

证书格式选择：腾讯云 SSL 控制台下载时选 **「Nginx（适用大部分场景）」**，得到：

- `*_bundle.crt` 或 `*_bundle.pem`：服务器证书 + 中间证书，配置到 `ssl_certificate`
- `*.key`：私钥，配置到 `ssl_certificate_key`
- `*.csr`、根证书：Nginx 不需要

不要选 Tomcat（pfx/JKS）、IIS（pfx）、Apache；这些是给其他服务器用的。

首次上线顺序：

```bash
# 1. 确认 DNS 已指向服务器，80/443 已在安全组和 ufw 放行
dig +short luoguancong.online

# 2. 上传腾讯云 Nginx 格式证书
sudo mkdir -p /etc/nginx/ssl/luoguancong.online
sudo cp luoguancong.online_bundle.crt luoguancong.online.key /etc/nginx/ssl/luoguancong.online/
sudo chmod 600 /etc/nginx/ssl/luoguancong.online/*.key
sudo chmod 644 /etc/nginx/ssl/luoguancong.online/*.crt /etc/nginx/ssl/luoguancong.online/*.pem

# 3. 启用带 443 的配置（证书文件必须已存在，否则 nginx -t 失败）
sudo cp Back-End/nginx.conf /etc/nginx/conf.d/financial.conf
sudo nginx -t && sudo systemctl reload nginx
```

也可用 Let's Encrypt 自动续期替代腾讯云证书：`certbot certonly --webroot -w /var/www/dist -d luoguancong.online`，然后把证书路径改回 `/etc/letsencrypt/live/luoguancong.online/`。

注意：大陆服务器上的域名通常需要 ICP 备案，否则 80/443 可能被云厂商拦截；证书申请也会失败。

## 部署步骤

```bash
# 本地构建
npm run build:prod

# 上传整个 dist（不能只传 index.html）
rsync -avz --delete Front-End/dist/ root@119.29.247.35:/var/www/dist/

# 服务器启动后端（仅本机监听）
cd /var/www/Back-End
nohup aktools --host 127.0.0.1 --port 6670 > /var/log/aktools.log 2>&1 &
```

## 验证方法

构建后检查产物：

```bash
cd Front-End
grep -o 'VITE_API_PORT 地址.\{0,140\}' dist/assets/axios-*.js
# 期望 baseURL 为空：const Xx=""

grep -rlo 'const [A-Za-z]*="undefined"' dist/assets/axios-*.js
# 期望无输出
```

线上验证：

```bash
curl -I https://luoguancong.online/
curl -s "https://luoguancong.online/api/public/stock_buffett_index_lg" | head -c 200
curl -I https://luoguancong.online/stock/a/market-temp
# 期望 200，且返回 index.html
```

## 线上出现 `/xxx/undefined/api/...` 的排查

现象：页面接口请求变成 `https://host/stock/a/undefined/api/public/...`，返回 404。

原因：线上运行的是旧构建，或构建时没有注入 `VITE_API_PORT`，axios 的 `baseURL` 被编译成字符串 `"undefined"`，浏览器按相对路径基于当前页面解析。

排查：

```bash
# 1. 看线上 index.html 引用的 JS hash
curl -s https://luoguancong.online/ | grep -o 'assets/index-[^"]*\.js'

# 2. 找对应的 axios 分包并检查
curl -s https://luoguancong.online/assets/axios-<hash>.js | grep -o 'const [A-Za-z]*="[^"]*"'
# 出现 "undefined" 即为旧构建
```

修复：确认 `Front-End/.env.production` 为 `VITE_API_PORT=''`，重新 `npm run build:prod`，上传**整个 dist**，浏览器强制刷新。只替换 index.html 会导致新旧 assets 不匹配。

## 注意事项

- `Front-End/dist` 已被 `.gitignore` 忽略，只提交源文件和 `.env.production`。
- 生产环境建议始终通过 Nginx 同域访问 `/api`，后端不对公网暴露 6670，也不会有跨域和混合内容问题。
- Python `SimpleHTTP` 不支持 SPA 回退，直接访问/刷新 `/stock/a/market-temp` 会 404，生产必须用 Nginx `try_files $uri $uri/ /index.html`。
- 每次改生产地址只改 `.env.production` 并重新构建，不要把 IP 写进业务代码。
