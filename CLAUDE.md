# CLAUDE.md — remotemac.ai/source

remotemac.ai 营销站源码（Next.js 静态导出）+ 两个轻后端：`orders-api`、`pilot-api`。产物以静态站发布到 Hostinger。

## 技术栈
- Next.js（App Router）+ React；`npm run build` 产出静态 `out/`
- 后端：`orders-api/`、`pilot-api/` 为独立 Node 服务，测试用 `node --test`
- 发布脚本：Python `scripts/package-hostinger.py`（打包）、`scripts/verify-hostinger.py`（发布前校验）
- 发布目标描述：`.hostinger/site.json`

## 目录职责
- `src/`：页面与组件；`public/`：静态资源；`docs/`：项目文档
- `orders-api/`：订单接口 + `*.test.mjs`；`pilot-api/`：试点接口
- `out/`：构建产物，**不要手改**，重新 build 生成
- `AGENTS.md`：`next dev` 自动写入的 Next.js 版本规则块，会被自动重加，删了也只是制造脏工作区

## 常用命令
```
npm run dev          # 本地开发
npm run build        # 静态导出到 out/
npm run lint
npm run test:orders  # node --test orders-api/*.test.mjs
```

## 部署
- 源码在 `main`；静态发布产物走 `deploy/hostinger-static` 分支，由 `scripts/package-hostinger.py` 生成后用 `verify-hostinger.py` 校验再上传。
- 规范域名 `https://www.remotemac.ai`（www 为 canonical）；GA4 已埋 `G-4VHD9PYCJV`。
- 旧的运营商品牌信息已全部去除，不要在文案里回流。

## 禁忌
- 不改 canonical / sitemap 的 www 口径，否则搜索收录会分叉。
- 不把真实密钥写进仓库：`.env.example` 只是模板。
- 写 Next 代码前先读 `node_modules/next/dist/docs/`，此版本与训练数据里的 Next.js 有破坏性差异。
- 不在 `main` 上直接塞 `out/` 产物。

当前状态以 `~/Desktop/00_原点知识库/自动化/巡检/claude-<日期>.md` 为准。