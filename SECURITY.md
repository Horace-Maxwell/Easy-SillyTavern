# 安全 · Security

**简体中文** · [English](#english)

## 报告安全问题

请不要直接发公开的 Issue 写细节。打开本仓库的 **Security** 页，点 **Report a vulnerability**，只有维护者看得到。

如果没有这个按钮，就发一个 Issue，只写「发现一个安全问题，想私下联系」，不要写细节，我们会找你。

只维护最新版。装好的工具箱选 **2 检查更新** 就会更新到最新版。

## 这个安装器会做什么、不会做什么

- 不需要管理员权限，所有东西都装在一个文件夹里，卸载就是删掉这个文件夹
- 酒馆从 npm 下载，用官方写的 sha512 校验；Node.js 用 `SHASUMS256.txt` 校验。校验不通过不会安装
- 只从 npm、nodejs.org、GitHub，以及它们在国内的镜像（npmmirror、jsDelivr）下载，不用第三方的 GitHub 加速代理
- 不收集、不上传任何东西。诊断报告只存在你的电脑上，要不要发给别人由你决定
- 诊断报告和运行记录会去掉密钥、代理密码和聊天内容。如果你在里面看到了，这就是安全问题，请按上面的办法告诉我们
- **备份文件里有你的 API 密钥和聊天记录**，只拷给自己

<a name="english"></a>

## English

**Reporting.** Please don't put details in a public issue. Open the **Security** tab of this repository and choose **Report a vulnerability**; only the maintainer sees it. If that button is missing, open an issue that says only that you found a security problem and would like to talk privately.

Only the latest version is maintained. Choose **2 Check for updates** in the toolbox to get it.

**What the installer does and does not do**

- It needs no admin rights and keeps everything in one folder; uninstalling deletes that folder
- SillyTavern comes from npm and is checked against the published sha512; Node.js is checked against `SHASUMS256.txt`. A failed check stops the install
- Downloads come only from npm, nodejs.org, GitHub and their mirrors npmmirror and jsDelivr, never from third-party GitHub proxies
- It collects and uploads nothing. The diagnostic report stays on your computer until you share it
- API keys, proxy passwords and chats are taken out of the report and the logs. If you find one there, that is a security problem: please report it as above
- **Backups contain your API keys and chats.** Keep them to yourself
