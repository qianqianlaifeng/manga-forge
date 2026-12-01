#!/usr/bin/env bash
# 画格工坊 · 一键部署到 GitHub Pages
# 用法：
#   export GH_TOKEN=ghp_xxx    # 需要 repo 权限的 Personal Access Token
#   export GH_USER=你的用户名
#   bash deploy.sh [仓库名]
set -euo pipefail

REPO="${1:-manga-forge}"
: "${GH_TOKEN:?请先 export GH_TOKEN=你的 GitHub Token}"
: "${GH_USER:?请先 export GH_USER=你的 GitHub 用户名}"

API="https://api.github.com"
auth=(-H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28")
cd "$(dirname "$0")"

echo "▸ 校验身份…"
who=$(curl -s "${auth[@]}" "$API/user" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("login",""))')
[ -n "$who" ] || { echo "✗ Token 无效"; exit 1; }
echo "  ✓ $who"

echo "▸ 创建 / 复用仓库 $REPO …"
code=$(curl -s -o /tmp/repo.json -w '%{http_code}' -X POST "${auth[@]}" "$API/user/repos" \
  -d "{\"name\":\"$REPO\",\"private\":false,\"description\":\"画格工坊 · 小说一键转漫画\",\"auto_init\":false}")
if [ "$code" = "201" ]; then echo "  ✓ 已创建"
elif [ "$code" = "422" ]; then echo "  · 仓库已存在，继续"
else echo "✗ 创建失败：$(cat /tmp/repo.json)"; exit 1; fi

echo "▸ 推送文件…"
FILES=$(find . -type f \
  -not -path "./.git/*" -not -path "./.github/*" -not -name "deploy.sh" \
  -not -name "deploy.ps1" -not -name ".DS_Store" | sed 's|^\./||' | sort)

for f in $FILES; do
  path=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$f")
  content=$(base64 -w0 < "$f" 2>/dev/null || base64 < "$f" | tr -d '\n')
  # 已存在则取 sha 以便覆盖
  sha=$(curl -s "${auth[@]}" "$API/repos/$who/$REPO/contents/$path" \
        | python3 -c 'import sys,json
try:
  print(json.load(sys.stdin).get("sha",""))
except Exception:
  print("")')
  body=$(python3 - "$f" "$content" "$sha" <<'PY'
import json,sys
name,content,sha=sys.argv[1],sys.argv[2],sys.argv[3]
d={"message":"update "+name,"content":content}
if sha: d["sha"]=sha
print(json.dumps(d))
PY
)
  st=$(curl -s -o /tmp/put.json -w '%{http_code}' -X PUT "${auth[@]}" "$API/repos/$who/$REPO/contents/$path" -d "$body")
  if [ "$st" = "200" ] || [ "$st" = "201" ]; then echo "  ✓ $f"; else echo "  ✗ $f → $(head -c 160 /tmp/put.json)"; fi
done

echo "▸ 开启 GitHub Pages…"
curl -s -X POST "${auth[@]}" "$API/repos/$who/$REPO/pages" \
  -d '{"source":{"branch":"main","path":"/"}}' > /tmp/pages.json || true
curl -s -X PUT "${auth[@]}" "$API/repos/$who/$REPO/pages" \
  -d '{"source":{"branch":"main","path":"/"}}' > /tmp/pages2.json || true

echo "▸ 完成。稍等 1 分钟，访问："
echo "  https://$who.github.io/$REPO/"
