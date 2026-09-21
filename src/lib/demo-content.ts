import type { ProjectDetail } from "./detail";

/**
 * 示例项目的演示内容（新结构：6 个详情模块 + 相册 + 在线演示 + 交付配置）。
 *
 * 这里只放"演示用"的示例数据：既用于首次建库（db.ts 的 seed），
 * 也用于给已存在但内容为空的示例项目补齐内容（backfill）。
 * 后台随时可以覆盖这些字段，补齐逻辑只在字段为空时生效。
 */

export type DemoContent = {
  demoUrl: string;
  gallery: string[];
  detail: ProjectDetail;
  deliveryUrl?: string;
  deliveryCode?: string;
  deliveryNote?: string;
};

export const DEMO_CONTENT: Record<string, DemoContent> = {
  "1": {
    demoUrl: "https://demo.example.com/qingge-music",
    gallery: [
      "/covers/demo/1-1.svg",
      "/covers/demo/1-2.svg",
      "/covers/demo/1-3.svg",
    ],
    deliveryUrl: "https://pan.example.com/s/qingge-music",
    deliveryCode: "qg8k",
    deliveryNote: "含源码 + 数据库脚本 + 部署文档；解压密码 qingge",
    detail: {
      techStack: [
        {
          label: "小程序",
          value: "原生微信小程序、Vant Weapp（搜索 / 歌单 / 播放器）",
        },
        { label: "管理端", value: "Vue 3、Vite、Pinia、Element Plus、ECharts" },
        {
          label: "后端",
          value: "Spring Boot 3.2、Spring Security、JWT、MyBatis-Plus",
        },
        { label: "数据库", value: "MySQL 8" },
        {
          label: "推荐能力",
          value: "基于播放历史的协同过滤推荐（不配第三方 Key 也能演示）",
        },
      ],
      versions: [
        "JDK 17、Maven 3.8+",
        "Node.js 18+、微信开发者工具",
        "Spring Boot 3.2、Vue 3",
        "MySQL 8.x，数据表 12 张（含系统表与业务表）",
      ],
      features: [
        {
          group: "微信小程序 · 用户端",
          desc: "面向普通听众的完整收听流程。",
          items: [
            "首页：轮播推荐、每日歌单、排行榜入口",
            "搜索：关键词联想、历史记录、热词",
            "歌单：创建 / 收藏 / 详情与批量播放",
            "播放器：进度拖动、循环模式、歌词滚动、后台播放",
            "我的：微信登录、收听历史、我的收藏",
          ],
        },
        {
          group: "Vue 管理后台",
          desc: "运营人员维护曲库与用户数据。",
          items: [
            "数据看板：播放趋势、热门歌曲 Top 榜（ECharts）",
            "歌曲管理：CRUD、音频上传、分类与标签",
            "歌单管理：推荐位配置与排序",
            "用户管理：状态查看、封禁与解封",
            "系统日志、菜单管理、登录与个人中心",
          ],
        },
      ],
      highlights: [
        "完整收听闭环 —— 搜索 / 推荐 → 歌单 → 播放 → 收听历史",
        "真实音频流式播放，支持进度拖动与后台播放",
        "协同过滤推荐，无第三方服务依赖即可演示",
        "前后端分离 + JWT 鉴权，接口分层清晰",
        "运营数据看板，答辩可直接展示业务数据",
      ],
      included: [
        "完整源码：springboot + vue + miniprogram",
        "数据库脚本：sql/music.sql（终态全量，含演示数据）",
        "配套文档：docs/项目说明.docx（技术栈、目录、数据表与部署启动说明）",
      ],
      topics: [
        "微信小程序 + SpringBoot 的完整信息系统毕设",
        "音乐 / 音频类小程序选题",
        "协同过滤推荐算法在业务系统中的落地",
        "前后端分离架构与 JWT 权限设计",
      ],
    },
  },

  "2": {
    demoUrl: "https://demo.example.com/vue3-admin",
    gallery: [
      "/covers/demo/2-1.svg",
      "/covers/demo/2-2.svg",
      "/covers/demo/2-3.svg",
    ],
    deliveryUrl: "https://pan.example.com/s/vue3-admin",
    deliveryCode: "va3m",
    deliveryNote: "含完整源码 + 接口 Mock 数据；npm i 后即可启动",
    detail: {
      techStack: [
        { label: "核心框架", value: "Vue 3.4（Composition API + `<script setup>`）" },
        { label: "构建工具", value: "Vite 5、TypeScript、ESLint + Prettier" },
        { label: "UI 组件", value: "Element Plus、自定义业务组件库" },
        { label: "状态与路由", value: "Pinia（持久化）、Vue Router 4 动态路由" },
        { label: "图表与工具", value: "ECharts 5、Axios 封装、dayjs" },
      ],
      versions: [
        "Node.js 18+、pnpm 8+",
        "Vue 3.4、Vite 5、TypeScript 5",
        "Element Plus 2.x、Pinia 2.x",
        "ECharts 5.x",
      ],
      features: [
        {
          group: "框架能力",
          desc: "中后台通用底座，开箱即用。",
          items: [
            "动态路由 + 菜单：后端下发菜单树，前端按权限注册路由",
            "按钮级权限：自定义 v-permission 指令控制操作可见性",
            "多标签页：页签缓存、右键关闭其他 / 关闭全部",
            "主题切换：亮色 / 暗色 / 跟随系统，CSS 变量实现",
            "布局切换：侧边栏 / 顶部导航 / 混合模式",
          ],
        },
        {
          group: "业务页面",
          desc: "覆盖常见中后台场景的示例页面。",
          items: [
            "登录：账号密码 + 图形验证码，Token 自动续期",
            "工作台：待办、快捷入口、数据卡片",
            "表格页：查询表单、分页、列配置、批量操作、导出",
            "表单页：基础表单、分步表单与校验示例",
            "异常页：403 / 404 / 500 与结果页",
          ],
        },
      ],
      highlights: [
        "一套可直接作为项目起点的中后台骨架",
        "路由、菜单、按钮三级权限模型完整可演示",
        "多标签页 + 页面缓存，贴近真实管理系统体验",
        "Axios 统一封装：请求拦截、错误码集中处理、Token 刷新",
        "全量 TypeScript，接口与组件类型完整",
      ],
      included: [
        "完整前端源码（Vue 3 + Vite + TS）",
        "Mock 服务与示例接口数据，无需后端即可跑通",
        "常用工具函数与请求封装（utils/request.ts）",
        "README：目录结构、权限配置与二次开发说明",
      ],
      topics: [
        "Vue3 中后台管理系统毕设选题",
        "前端工程化与权限路由设计",
        "通用后台框架的组件封装实践",
        "TypeScript 在 Vue3 项目中的落地",
      ],
    },
  },

  "3": {
    demoUrl: "https://demo.example.com/springboot-mall",
    gallery: [
      "/covers/demo/3-1.svg",
      "/covers/demo/3-2.svg",
      "/covers/demo/3-3.svg",
    ],
    deliveryUrl: "https://pan.example.com/s/springboot-mall",
    deliveryCode: "sb2m",
    deliveryNote: "含微服务全套源码 + Nacos 配置 + Docker Compose 一键启动",
    detail: {
      techStack: [
        { label: "基础框架", value: "Spring Boot 3.2、Spring Cloud Alibaba" },
        { label: "注册与配置", value: "Nacos 2.x（服务注册、配置中心）" },
        { label: "网关与鉴权", value: "Spring Cloud Gateway、JWT + Redis" },
        { label: "数据层", value: "MySQL 8、MyBatis-Plus、Redis 7 缓存" },
        { label: "中间件", value: "RocketMQ（订单消息）、Seata（分布式事务）" },
        { label: "前端", value: "Vue 3 + Vite 商城前台与运营后台" },
      ],
      versions: [
        "JDK 17、Maven 3.8+",
        "Spring Boot 3.2、Spring Cloud 2023.x",
        "MySQL 8.x、Redis 7.x、Nacos 2.3",
        "Node.js 18+、Vue 3",
      ],
      features: [
        {
          group: "商城前台",
          desc: "面向买家的购物流程。",
          items: [
            "首页：楼层装修、分类导航、秒杀专区",
            "商品：列表筛选、详情、SKU 规格选择、评价",
            "购物车：加购、勾选、金额实时计算",
            "下单：地址管理、优惠券、订单确认与支付回调",
            "会员中心：订单列表、物流跟踪、退款申请",
          ],
        },
        {
          group: "运营后台",
          desc: "平台侧的运营与配置能力。",
          items: [
            "商品管理：SPU / SKU 维护、上下架、库存预警",
            "订单管理：发货、改价、售后审核",
            "营销管理：优惠券、秒杀活动、满减规则",
            "数据看板：GMV、转化率、品类销售排行",
          ],
        },
        {
          group: "服务端能力",
          desc: "微服务拆分与关键中间件实践。",
          items: [
            "服务拆分：用户 / 商品 / 订单 / 支付 / 库存 五个服务",
            "秒杀：Redis 预扣库存 + RocketMQ 异步下单削峰",
            "分布式事务：Seata AT 模式保证下单扣库存一致性",
            "网关统一鉴权与限流，接口文档由 Knife4j 生成",
          ],
        },
      ],
      highlights: [
        "真正的微服务拆分，不是单体套壳",
        "秒杀链路完整：预扣库存 → 异步下单 → 超时回补",
        "Seata 分布式事务落地，下单与扣库存强一致",
        "Docker Compose 一键拉起 MySQL / Redis / Nacos / RocketMQ",
        "压测脚本附赠，可展示 QPS 与限流效果",
      ],
      included: [
        "微服务全套源码：gateway + 5 个业务服务 + common",
        "数据库脚本：sql/（各服务分库脚本 + 初始化数据）",
        "中间件编排：docker-compose.yml 与 Nacos 配置导出",
        "部署文档：docs/部署与启动.md、接口说明.md",
      ],
      topics: [
        "SpringBoot + SpringCloud 微服务电商毕设",
        "分布式事务与高并发秒杀设计",
        "微服务架构下的鉴权与网关实践",
        "Redis 缓存与消息队列在电商中的应用",
      ],
    },
  },

  "4": {
    demoUrl: "https://demo.example.com/python-spider",
    gallery: [
      "/covers/demo/4-1.svg",
      "/covers/demo/4-2.svg",
      "/covers/demo/4-3.svg",
    ],
    deliveryUrl: "https://github.com/example/python-spider-collection",
    deliveryNote: "开源仓库，可直接 clone 或下载 zip",
    detail: {
      techStack: [
        { label: "请求与解析", value: "requests、httpx、BeautifulSoup4、lxml" },
        { label: "爬虫框架", value: "Scrapy 2.11（含中间件与管道）" },
        { label: "动态渲染", value: "Playwright（绕过 JS 渲染与部分反爬）" },
        { label: "存储", value: "MySQL、MongoDB、CSV / Excel 导出" },
        { label: "数据可视化", value: "pandas、Matplotlib、Pyecharts" },
      ],
      versions: [
        "Python 3.11+",
        "Scrapy 2.11、requests 2.32",
        "Playwright 1.4x（需 playwright install chromium）",
        "MySQL 8.x / MongoDB 6.x（按章节选装）",
      ],
      features: [
        {
          group: "入门到进阶案例",
          desc: "按难度递进的实战案例集。",
          items: [
            "静态页面：豆瓣电影 Top250 抓取与 CSV 落库",
            "分页与详情页：招聘网站职位信息两级抓取",
            "登录与会话：Cookie / Token 维持登录态",
            "动态渲染：Playwright 抓取异步加载列表",
            "Scrapy 工程：多爬虫、去重管道与增量抓取",
          ],
        },
        {
          group: "反爬与数据产出",
          desc: "应对常见反爬手段并产出分析结果。",
          items: [
            "请求头伪装、UA 池与代理 IP 轮换",
            "限速与重试：自适应延迟 + 指数退避",
            "验证码场景：打码平台接入示例",
            "数据清洗：pandas 去重、缺失值处理",
            "可视化报告：行业薪资分布与词云图",
          ],
        },
      ],
      highlights: [
        "9 个独立案例，每个都能单独运行",
        "同时覆盖 requests 与 Scrapy 两种技术路线",
        "反爬章节讲清原理，不是硬编码绕过",
        "从抓取到可视化形成完整数据链路",
        "代码含详细中文注释，适合教学与自学",
      ],
      included: [
        "全部案例源码（按章节分目录）",
        "依赖清单 requirements.txt 与运行说明",
        "示例数据集与可视化脚本",
        "常见反爬问题排查笔记",
      ],
      topics: [
        "Python 网络爬虫课程设计 / 毕设",
        "数据采集与可视化分析选题",
        "Scrapy 框架的工程化应用",
        "反爬虫与反反爬虫技术研究",
      ],
    },
  },

  "5": {
    demoUrl: "https://demo.example.com/go-chat",
    gallery: [
      "/covers/demo/5-1.svg",
      "/covers/demo/5-2.svg",
      "/covers/demo/5-3.svg",
    ],
    deliveryUrl: "https://pan.example.com/s/go-chat",
    deliveryCode: "go7c",
    deliveryNote: "含服务端 + Web 前端源码，go run 即可启动",
    detail: {
      techStack: [
        { label: "服务端", value: "Go 1.22、Gin、gorilla/websocket" },
        { label: "并发模型", value: "goroutine + channel，Hub 广播模型" },
        { label: "存储", value: "MySQL 8（消息持久化）、Redis 7（在线状态）" },
        { label: "前端", value: "原生 HTML / JS + Tailwind CSS" },
        { label: "部署", value: "Docker、Nginx 反向代理（含 WebSocket 升级配置）" },
      ],
      versions: [
        "Go 1.22+",
        "MySQL 8.x、Redis 7.x",
        "Gin 1.9、gorilla/websocket 1.5",
        "Docker 24+（可选）",
      ],
      features: [
        {
          group: "聊天核心",
          desc: "实时通信的基础能力。",
          items: [
            "多房间：创建 / 加入 / 退出，房间内独立广播",
            "私聊：点对点消息与未读提醒",
            "在线列表：实时同步在线用户与人数统计",
            "消息类型：文本、图片、系统通知",
            "历史消息：分页拉取，支持离线补拉",
          ],
        },
        {
          group: "服务端设计",
          desc: "高并发场景下的连接管理。",
          items: [
            "连接管理：Hub 注册 / 注销，避免并发写 panic",
            "心跳保活：Ping / Pong + 读超时自动断开",
            "消息持久化：异步落库，不阻塞广播",
            "优雅关闭：接收信号后广播下线并关闭连接",
            "压测：附赠脚本模拟数千并发连接",
          ],
        },
      ],
      highlights: [
        "标准 Go 并发写法，Hub 模型清晰易读",
        "连接生命周期完整：鉴权 → 心跳 → 断线清理",
        "消息异步落库，广播不被数据库拖慢",
        "含压测脚本，可展示并发连接与消息延迟",
        "Nginx 升级配置现成，部署少踩坑",
      ],
      included: [
        "Go 服务端完整源码（含注释）",
        "Web 前端页面与静态资源",
        "数据库脚本 sql/chat.sql",
        "部署文档：Dockerfile、Nginx 配置与压测说明",
      ],
      topics: [
        "Go 语言 WebSocket 实时通信毕设",
        "高并发连接管理与 goroutine 实践",
        "即时通讯系统设计与实现",
        "Go 后端项目课程设计",
      ],
    },
  },

  "6": {
    demoUrl: "https://demo.example.com/ai-assistant",
    gallery: [
      "/covers/demo/6-1.svg",
      "/covers/demo/6-2.svg",
      "/covers/demo/6-3.svg",
    ],
    deliveryUrl: "https://pan.example.com/s/ai-assistant",
    deliveryCode: "ai9k",
    deliveryNote: "含前后端源码；填自己的 API Key 即可运行，附离线 Mock 模式",
    detail: {
      techStack: [
        { label: "后端", value: "Python 3.11、FastAPI、Uvicorn、SQLAlchemy" },
        { label: "模型接入", value: "OpenAI 兼容协议（可换任意大模型服务）" },
        { label: "流式输出", value: "SSE（Server-Sent Events）逐字返回" },
        { label: "前端", value: "Vue 3 + Vite、Markdown 渲染、代码高亮" },
        { label: "存储", value: "SQLite / PostgreSQL（会话与消息）" },
      ],
      versions: [
        "Python 3.11+、FastAPI 0.11x",
        "Node.js 18+、Vue 3.4",
        "SQLite 3（默认）或 PostgreSQL 15",
        "无需 GPU，调用云端模型 API",
      ],
      features: [
        {
          group: "对话能力",
          desc: "面向日常问答的完整交互。",
          items: [
            "流式回复：打字机效果逐字输出，可中途停止",
            "多轮上下文：按会话保存历史，支持滑动窗口截断",
            "多会话管理：新建 / 重命名 / 删除 / 搜索",
            "提示词模板：预设角色（代码助手、文案润色等）",
            "Markdown 渲染：表格、代码块高亮与一键复制",
          ],
        },
        {
          group: "工程能力",
          desc: "让它更像一个可交付的产品。",
          items: [
            "API Key 后端托管，前端不暴露密钥",
            "离线 Mock 模式：未配置 Key 也能演示完整交互",
            "用量统计：Token 消耗与请求次数记录",
            "错误重试与超时处理，断流自动恢复",
            "Docker 部署与 Nginx 反代示例",
          ],
        },
      ],
      highlights: [
        "真正的流式输出，不是等全文返回再显示",
        "无 Key 也能跑通演示（Mock 模式），答辩不怕断网",
        "会话与上下文管理完整，贴近真实产品",
        "提示词模板可后台维护，方便扩展场景",
        "前后端分离，接口文档由 FastAPI 自动生成",
      ],
      included: [
        "后端源码（FastAPI + 模型调用封装）",
        "前端源码（Vue3 聊天界面）",
        "数据库脚本与会话表结构说明",
        "部署文档：环境变量说明、Docker 与 Nginx 配置",
      ],
      topics: [
        "大模型应用开发毕设选题",
        "流式输出与 SSE 在前端的落地",
        "智能问答系统的设计与实现",
        "AI 助手类产品的工程化实践",
      ],
    },
  },

  "7": {
    demoUrl: "https://demo.example.com/blog-resume",
    gallery: [
      "/covers/demo/7-1.svg",
      "/covers/demo/7-2.svg",
      "/covers/demo/7-3.svg",
    ],
    deliveryUrl: "https://github.com/example/nextjs-blog-template",
    deliveryNote: "开源模板仓库，含示例文章与部署配置",
    detail: {
      techStack: [
        { label: "框架", value: "Next.js 15（App Router）、React 19" },
        { label: "样式", value: "Tailwind CSS 4、暗色主题变量" },
        { label: "内容", value: "Markdown / MDX、代码高亮、目录自动生成" },
        { label: "SEO", value: "动态 metadata、sitemap.xml、RSS 订阅" },
        { label: "部署", value: "静态导出或 Vercel / Docker 部署" },
      ],
      versions: [
        "Node.js 20+",
        "Next.js 15、React 19",
        "Tailwind CSS 4",
        "TypeScript 5",
      ],
      features: [
        {
          group: "博客",
          desc: "写作与阅读体验。",
          items: [
            "文章列表：标签筛选、分页、置顶",
            "文章详情：目录锚点、代码高亮、上一篇 / 下一篇",
            "标签与归档：按标签与年份聚合",
            "全文搜索：本地索引，无需后端",
            "评论占位：可一键接入第三方评论服务",
          ],
        },
        {
          group: "简历与站点",
          desc: "把个人主页一起做掉。",
          items: [
            "简历页：技能标签、项目经历、时间轴样式",
            "暗色主题：跟随系统并记住用户选择",
            "响应式：移动端抽屉导航",
            "SEO：结构化数据、OG 图与 RSS",
            "访问统计占位：可接入自建埋点",
          ],
        },
      ],
      highlights: [
        "博客 + 简历二合一，一个站点够用",
        "全部静态生成，部署到任何静态托管都不花钱",
        "Markdown 写作，新增文章只需放一个文件",
        "SEO 与 OG 图开箱即用，分享到社交平台有卡片",
        "代码简洁无冗余依赖，适合二次开发",
      ],
      included: [
        "完整 Next.js 源码",
        "示例文章与 MDX 组件",
        "SEO 配置：sitemap、robots、RSS 生成脚本",
        "部署说明：静态导出 / Docker / Vercel 三种方式",
      ],
      topics: [
        "个人博客 / 个人主页课程设计",
        "Next.js 静态站点生成实践",
        "前端 SEO 与可访问性优化",
        "Markdown 内容管理与渲染",
      ],
    },
  },

  "8": {
    demoUrl: "https://demo.example.com/takeaway",
    gallery: [
      "/covers/demo/8-1.svg",
      "/covers/demo/8-2.svg",
      "/covers/demo/8-3.svg",
    ],
    deliveryUrl: "https://pan.example.com/s/takeaway",
    deliveryCode: "tw4d",
    deliveryNote: "含用户端小程序 + 骑手端 + 商家后台 + 服务端全套源码",
    detail: {
      techStack: [
        { label: "用户端", value: "微信小程序（点餐、下单、订单跟踪）" },
        { label: "骑手端", value: "微信小程序（接单、导航、送达确认）" },
        { label: "商家后台", value: "Vue 3 + Element Plus（菜品、订单、报表）" },
        { label: "服务端", value: "Spring Boot 3.2、MyBatis-Plus、JWT" },
        { label: "数据与缓存", value: "MySQL 8、Redis 7（购物车、订单号生成）" },
      ],
      versions: [
        "JDK 17、Maven 3.8+",
        "Node.js 18+、微信开发者工具",
        "MySQL 8.x、Redis 7.x",
        "Spring Boot 3.2、Vue 3",
      ],
      features: [
        {
          group: "用户端小程序",
          desc: "顾客从选餐到收货的流程。",
          items: [
            "门店与定位：附近门店、配送范围校验",
            "点餐：分类菜单、规格加料、购物车",
            "下单：地址选择、备注、优惠券抵扣",
            "支付：微信支付下单与回调（含沙箱说明）",
            "订单：状态跟踪、催单、评价与售后",
          ],
        },
        {
          group: "骑手端与商家后台",
          desc: "履约侧的接单与运营。",
          items: [
            "骑手端：抢单大厅、订单路线、送达确认与收入统计",
            "商家后台：菜品管理、上下架与库存",
            "订单处理：接单、出餐、呼叫骑手、异常取消",
            "营业报表：营业额、单量、菜品销量排行",
          ],
        },
      ],
      highlights: [
        "三端齐全：用户、骑手、商家，业务闭环完整",
        "Redis 生成订单号并缓存购物车，避免重复下单",
        "配送范围与运费按距离计算，规则可后台配置",
        "订单状态机清晰，答辩讲解逻辑顺畅",
        "微信支付流程完整，附沙箱与真机调试说明",
      ],
      included: [
        "全套源码：用户端小程序 + 骑手端小程序 + 商家后台 + 服务端",
        "数据库脚本：sql/takeaway.sql（含演示菜单与门店数据）",
        "接口文档与订单状态流转图",
        "部署文档：小程序配置、支付回调与服务器部署说明",
      ],
      topics: [
        "微信小程序 + SpringBoot 外卖 / 点餐系统毕设",
        "多端协同的业务系统设计",
        "订单状态机与配送调度算法",
        "微信支付接入与回调处理",
      ],
    },
  },

  "9": {
    demoUrl: "https://demo.example.com/api-toolkit",
    gallery: [
      "/covers/demo/9-1.svg",
      "/covers/demo/9-2.svg",
      "/covers/demo/9-3.svg",
    ],
    deliveryUrl: "https://pan.example.com/s/api-toolkit",
    deliveryCode: "at5k",
    deliveryNote: "含服务端 + 在线调试页面源码；接口全部自带 Swagger 文档",
    detail: {
      techStack: [
        { label: "服务端", value: "Spring Boot 3.2、Spring Web、Hutool" },
        { label: "接口文档", value: "SpringDoc OpenAPI 3（Swagger UI）" },
        { label: "缓存与限流", value: "Redis 7、令牌桶限流（Bucket4j）" },
        { label: "前端", value: "Vue 3 + Vite，各工具的在线试用页面" },
        { label: "部署", value: "Docker 单镜像，一条命令启动" },
      ],
      versions: [
        "JDK 17、Maven 3.8+",
        "Spring Boot 3.2、Hutool 5.8",
        "Redis 7.x（可选，未装则降级为内存缓存）",
        "Node.js 18+、Vue 3",
      ],
      features: [
        {
          group: "工具接口",
          desc: "开箱即用的常用小工具。",
          items: [
            "短链：长链转短链、跳转、访问统计与过期策略",
            "二维码：文本 / 链接生成，支持 Logo 与尺寸参数",
            "图床：图片上传、格式校验、防盗链与 CDN 前缀",
            "签名校验：HMAC 签名生成与验签示例",
            "格式转换：JSON ↔ XML ↔ YAML、时间戳互转",
          ],
        },
        {
          group: "工程能力",
          desc: "让它能直接用于生产对接。",
          items: [
            "统一响应体与全局异常处理",
            "接口限流：按 IP / 按 Key 的令牌桶限流",
            "API Key 管理：申请、启停与调用统计",
            "Swagger 在线文档与调试页面",
            "Docker 部署与健康检查接口",
          ],
        },
      ],
      highlights: [
        "一个服务搞定多个常用小工具，避免重复造轮子",
        "每个接口都有在线试用页面，演示直观",
        "限流与鉴权完整，适合作为开放接口底座",
        "Swagger 文档自动生成，对接成本低",
        "无 Redis 也能跑，本地开发零门槛",
      ],
      included: [
        "服务端源码（各工具模块独立分包）",
        "前端在线调试页面源码",
        "接口文档导出（OpenAPI JSON）与使用示例",
        "Docker 部署文件与启动说明",
      ],
      topics: [
        "SpringBoot 工具类接口服务毕设",
        "开放 API 的鉴权与限流设计",
        "短链 / 二维码等实用功能实现",
        "后端接口工程化与文档规范",
      ],
    },
  },
};

// 兼容旧调用：按 id 取演示内容
export function getDemoContent(id: string): DemoContent | undefined {
  return DEMO_CONTENT[id];
}
