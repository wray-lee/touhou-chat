# 和 Claude 比东方

给同好会用的聊天页：Claude（或你换上的别的模型）带着一叠东方 Project 角色卡，和会员比谁更懂东方。拿到密钥的人能对话，其他人只能看。

- 密钥只管能不能说话。每一局是一个 Claude Code 会话，有密钥的人可以开新局，也可以接着聊任何一局，包括别人开的。
- Claude 能搜索网页，也能打开几个东方 wiki。查了什么不会显示在页面上，会员问依据时它会给来源。
- 站长在 `/admin` 发密钥、停用、换新、改每日次数和每条消息的字数上限、删对局，也在那里开关整个服务。

## 部署

需要 Docker 和一个兼容 Anthropic Messages API、用 Bearer token 登录的网关。镜像目前只有 amd64。

```sh
mkdir touhou-chat && cd touhou-chat
curl -fsSLO https://raw.githubusercontent.com/wray-lee/touhou-chat/main/compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/wray-lee/touhou-chat/main/.env.example
chmod 600 .env
# 填好 .env 里的 ADMIN_KEY 和 ANTHROPIC_BASE_URL，再启动
docker compose up -d
```

容器只监听 `127.0.0.1:8078`。对外开放时在前面加一层 HTTPS，写法见 `nginx.conf`。

第一次使用：打开 `/admin`，密码填 `.env` 里的 `ADMIN_KEY`，用户名留空。填入网关 token，打开服务，再新建密钥发给会员。密钥只显示一次。

更新：

```sh
docker compose pull && docker compose up -d
```

聊天记录、密钥和网关 token 都在 `data` 卷里。`docker compose down -v` 会把它们一起删掉。

## 换模型

改 `.env`，再跑一次 `docker compose up -d`：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `MODEL` | `opus` | 网关认识的模型名。`opus`、`sonnet`、`haiku` 是 Claude Code 自带的别名 |
| `EFFORT` | `high` | `low`、`medium`、`high`、`xhigh`、`max`，写错会拒绝启动 |
| `BOT_NAME` | `Claude` | 页面和 system prompt 里的名字，换模型时一起改 |

网关要支持 Anthropic 的 `web_search` 工具，搜索才有结果；不支持的话照样能聊，只是搜不到。搜索和读网页想用别的模型，见 `.env.example` 里的可选项。

已有的对局会接着原来的上下文，由新模型继续答。

有的网关线路会丢掉 system prompt，模型就不知道角色设定。换完开一局新的，问一句“会里的人为什么来找你”，答不上来就是丢了，换一条线路或模型。

## 换成自己的角色

整份 system prompt 就是 `context/context.md`，里面的 `{BOT_NAME}` 会换成上面的名字。不想重新构建的话，在 `compose.yml` 的 `volumes` 里加一项 `./context.md:/app/context.md:ro`。

## 自己构建

```sh
docker build -t ghcr.io/wray-lee/touhou-chat .
docker compose up -d
```

`test/check.py` 会对一个运行中的服务从头走一遍，会真的调用模型，产生费用。它会开关服务并改写网关 token，只对试用实例跑。

## 说明

东方 Project 是上海爱丽丝幻乐团的作品，这里是非官方的爱好者项目。角色卡对照 THBWiki 和英文 Touhou Wiki 整理，可能有错。
