 # Superset 看板数据智能分析
 
 一个浏览器扩展：读取 Superset 看板数据，按需选择图表发送给大模型并返回分析结论。
 
 ## 主要功能
 - 从 Superset 看板页面提取数据
 - 支持选择图表后再分析
 - 保存分析历史便于回顾
 - 可配置 LLM 接口地址、密钥、模型与系统提示词
 
 ## 安装方式
 1. 打开 Chrome 或 Edge 的扩展管理页。
 2. 开启开发者模式。
 3. 点击“加载已解压的扩展程序”，选择本项目目录。
 
 ## 使用流程
 1. 打开 Superset 看板页面。
 2. 点击扩展图标打开弹窗。
 3. 点击“提取页面数据”加载图表。
 4. 选择需要分析的图表并点击“分析已选择”。
 5. 在弹窗查看分析结果与历史记录。
 
 ## 配置说明
 进入 Options 页面并填写：
 - API Base URL
 - API Key
 - Model
 - System Prompt
 
 ## 支持页面
 内容脚本匹配：
 - https://*/superset/*
 - http://*/superset/*
 - https://*/api/v1/dashboard/*
 - http://*/api/v1/dashboard/*
 - *://*/superset/dashboard/*
 
 ## 目录结构
 - src/background.js：后台服务与消息路由
 - src/contentScript.js：注入与数据提取
 - src/inject.js：页面级数据访问
 - src/popup.html / popup.js / popup.css：弹窗交互
 - src/options.html / options.js / options.css：模型配置
 - src/data.html / data.js / data.css：发送数据查看
