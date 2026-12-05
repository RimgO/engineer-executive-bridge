// Issue とコメントを読み、AI で相手向けに変換して返信する。
// 依存パッケージなし。Node 20 以上の fetch を使う。
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = "<!-- bridge:ai -->";
const MAX_INPUT = 12000;
const TRUSTED = ["OWNER", "MEMBER", "COLLABORATOR"];
const LABELS = {
  "tech-to-exec": { color: "1d6a96", description: "技術から経営への相談" },
  "exec-to-tech": { color: "bf4329", description: "経営から技術への相談" },
  "ai-converted": { color: "6b7280", description: "AIが変換を返信済み" },
};
const DIR_NAME = { "tech-to-exec": "技術 → 経営", "exec-to-tech": "経営 → 技術" };
const OPPOSITE = { "tech-to-exec": "exec-to-tech", "exec-to-tech": "tech-to-exec" };
const COMMANDS = [
  { mode: "reply", names: ["/reply", "/返信"] },
  { mode: "check", names: ["/check", "/確認"] },
  { mode: "retry", names: ["/retry", "/再変換"] },
];

const env = process.env;
const DRY = env.DRY_RUN === "1";
const MODEL = env.BRIDGE_MODEL || "claude-sonnet-5-5";
const [OWNER, REPO] = (env.GITHUB_REPOSITORY || "/").split("/");

export function detectDirection(issue) {
  const names = (issue.labels || []).map((l) => (typeof l === "string" ? l : l.name));
  if (names.includes("tech-to-exec")) return "tech-to-exec";
  if (names.includes("exec-to-tech")) return "exec-to-tech";
  const t = issue.title || "";
  if (t.startsWith("[技術→経営]")) return "tech-to-exec";
  if (t.startsWith("[経営→技術]")) return "exec-to-tech";
  return null;
}

export function parseCommand(body) {
  const text = (body || "").trimStart();
  for (const c of COMMANDS) {
    for (const n of c.names) {
      if (text === n || text.startsWith(n + " ") || text.startsWith(n + "\n") || text.startsWith(n + "\r")) {
        return { mode: c.mode, rest: text.slice(n.length).trim() };
      }
    }
  }
  return null;
}

const clip = (s) => {
  const t = (s || "").trim();
  return t.length > MAX_INPUT ? t.slice(0, MAX_INPUT) + "\n(以下省略)" : t;
};

async function gh(method, url, body) {
  const res = await fetch(`https://api.github.com${url}`, {
    method,
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
      "user-agent": "engineer-executive-bridge",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok && res.status !== 422) throw new Error(`GitHub API ${method} ${url}: ${res.status}`);
  return res.status === 204 ? null : res.json();
}

async function comment(number, text) {
  if (DRY) return console.log("---- コメント(試験) ----\n" + text);
  await gh("POST", `/repos/${OWNER}/${REPO}/issues/${number}/comments`, { body: text });
}

async function addLabels(number, names) {
  if (DRY) return console.log("ラベル(試験):", names.join(", "));
  for (const n of names) {
    // 既にあれば 422 が返る。無視してよい。
    await gh("POST", `/repos/${OWNER}/${REPO}/labels`, { name: n, ...LABELS[n] });
  }
  await gh("POST", `/repos/${OWNER}/${REPO}/issues/${number}/labels`, { labels: names });
}

async function lastAiConversion(number) {
  if (DRY) return env.DRY_CONTEXT || "";
  const list = await gh("GET", `/repos/${OWNER}/${REPO}/issues/${number}/comments?per_page=100`);
  const hit = (list || []).filter((c) => (c.body || "").includes(MARK)).pop();
  return hit ? hit.body.replace(MARK, "") : "";
}

async function prompt(name) {
  return readFile(path.join(ROOT, "prompts", `${name}.md`), "utf8");
}

async function askClaude(system, user) {
  if (DRY) {
    console.log("---- system ----\n" + system + "\n---- user ----\n" + user);
    return "(試験実行のためAIは呼び出していません)";
  }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 2000,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`AIの呼び出しに失敗しました(状態コード ${res.status})`);
  const data = await res.json();
  const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  if (!text) throw new Error("AIから本文が返りませんでした");
  return text;
}

function wrap(title, body, tail) {
  return [
    MARK,
    `### 🤖 ${title}`,
    "",
    body,
    "",
    "---",
    tail,
    "<sub>AIによる下書きです。数値と前提は必ず書き手が確認してください。</sub>",
  ].join("\n");
}

const HELP = [
  "次にできること(コメントの先頭に書きます):",
  "- `/reply 本文` 受け手の返事を、書き手の言葉に変換する",
  "- `/check 本文` 受け手が自分の言葉で言い直した理解を、元の相談と照合する",
  "- `/retry` 相談の本文を直したあと、変換をやり直す",
].join("\n");

async function main() {
  const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, "utf8"));
  const issue = event.issue;
  if (!issue || issue.pull_request) return console.log("対象外: Issueではありません");
  if (event.sender?.type === "Bot") return console.log("対象外: ボットの投稿です");

  const isComment = Boolean(event.comment);
  const cmd = isComment ? parseCommand(event.comment.body) : null;
  if (isComment && !cmd) return console.log("対象外: コマンドではありません");

  const direction = detectDirection(issue);
  if (!direction) return console.log("対象外: 相談の向きが分かりません");

  const who = isComment ? event.comment.author_association : issue.author_association;
  if (env.BRIDGE_ALLOW_PUBLIC !== "true" && !TRUSTED.includes(who)) {
    if (!isComment) {
      await comment(issue.number, `${MARK}\nこのリポジトリでは、AIによる変換を管理者と協力者の相談に限っています。管理者が \`/retry\` とコメントすると変換されます。`);
    }
    return console.log("対象外: 権限のない投稿者です");
  }

  if (!DRY && !env.ANTHROPIC_API_KEY) {
    await comment(issue.number, `${MARK}\nAIのAPIキーが未設定のため変換できませんでした。リポジトリの Settings → Secrets and variables → Actions に \`ANTHROPIC_API_KEY\` を登録し、\`/retry\` とコメントしてください。`);
    return;
  }

  const common = await prompt("common");
  const original = clip(issue.body);
  const mode = cmd ? cmd.mode : "convert";

  try {
    if (mode === "convert" || mode === "retry") {
      if (!original) return comment(issue.number, `${MARK}\n相談の本文が空です。本文を書いてから \`/retry\` とコメントしてください。`);
      const out = await askClaude(
        `${common}\n\n${await prompt(direction)}`,
        `次の相談を変換してください。\n\n件名: ${issue.title}\n\n<material>\n${original}\n</material>`
      );
      await comment(issue.number, wrap(`変換結果(${DIR_NAME[direction]})`, out, HELP));
      await addLabels(issue.number, [direction, "ai-converted"]);
    } else if (mode === "reply") {
      if (!cmd.rest) return comment(issue.number, `${MARK}\n\`/reply\` のあとに返事の本文を書いてください。`);
      const back = OPPOSITE[direction];
      const out = await askClaude(
        `${common}\n\n${await prompt(back)}`,
        `これは、下の相談に対する受け手からの返事です。返事を、相談の書き手が使える形に変換してください。相談の内容は背景として参照するだけにし、変換するのは返事です。\n\n<context>\n${original}\n</context>\n\n<material>\n${clip(cmd.rest)}\n</material>`
      );
      await comment(issue.number, wrap(`返事の変換(${DIR_NAME[back]})`, out, HELP));
    } else if (mode === "check") {
      if (!cmd.rest) return comment(issue.number, `${MARK}\n\`/check\` のあとに、あなたの理解を自分の言葉で書いてください。`);
      const converted = clip(await lastAiConversion(issue.number));
      const out = await askClaude(
        `${common}\n\n${await prompt("check")}`,
        `<context>\n【元の相談】\n${original}\n\n【AIが変換した1枚】\n${converted || "(なし)"}\n</context>\n\n<material>\n${clip(cmd.rest)}\n</material>`
      );
      await comment(issue.number, wrap("往復の確認", out, "ずれがあれば、書き手が本文を直して `/retry` とコメントしてください。"));
    }
  } catch (e) {
    console.error(e);
    await comment(issue.number, `${MARK}\n変換に失敗しました。${e.message}\n時間をおいて \`/retry\` とコメントしてください。`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
