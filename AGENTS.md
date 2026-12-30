# AGENTS.md — 给 AI 维护者的说明

本仓库是一个 **Chrome / Chromium Manifest V3 浏览器扩展**（MeTube 助手：把 B站 / YouTube 等视频一键以最高画质发送到自建 MeTube 服务器），无构建步骤，源码即产物。

## 目录

- `manifest.json`：扩展清单，**版本号在这里**；权限、host_permissions、快捷键也在
- `background.js`：Service Worker（消息转发、请求 MeTube API、结果通知）
- `content.js`：页面注入（悬浮球 / 右键 / 快捷键入口）
- `lib/api.js`：MeTube API 封装
- `lib/sites.js`：站点识别与 URL 处理（白名单参数、平台判断）
- `lib/store.js`：设置存储，**默认服务器地址 `DEFAULT_SERVER_URL` 在这里**（当前为作者内网地址 `http://192.168.2.100:8081`，属正常默认值，不要改成公网地址）
- `options.html/css/js`、`popup.html/css/js`：设置页与弹窗
- `icons/`：图标
- `README.md`：功能、跨域说明、设置、常见问题

## 本地加载 / 调试

1. 打开 `chrome://extensions`，开启「开发者模式」
2. 「加载已解压的扩展程序」选择仓库根目录
3. 首次安装会自动打开设置页，确认 MeTube 服务器地址
4. 改完在扩展页点「重新加载」并刷新目标视频页面

## 发版流程（发布 zip 安装包）

下载链接固定为：

```
https://github.com/vc68/metube-helper/releases/latest/download/metube-helper.zip
```

1. 修改 `manifest.json` 的 `version`
2. 提交并 push 到 `main`
3. 打包 zip：**根目录即 `manifest.json`**（排除 `.git/`、`.gitignore`），**文件名必须是 `metube-helper.zip`**
4. 发布 Release：
   ```bash
   gh release create v<版本> metube-helper.zip --repo vc68/metube-helper --title "v<版本>" --notes "更新说明"
   ```
5. 验证 `https://github.com/vc68/metube-helper/releases/latest/download/metube-helper.zip` 可下载且解压后根目录有 `manifest.json`

## 约束与注意

- 不要改仓库名、zip 文件名、`latest/download` 链接格式
- 没有自动化测试：改动后需在 B站 / YouTube 页面实测「一键发送」与结果提示
- 一键发送固定使用 `quality=best` + `format=any` + `codec=auto`
- 跨域依赖 MeTube 服务端返回的 CORS 头，不要改成绕过的方案（见 README「关于跨域」）
