// @ts-check
"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const STICKY_MARKER = "<!-- aion-web-pr-bot-review -->";
const DEFAULT_AI_MODEL = "openai/gpt-4o-mini";

/** @type {Record<string, { color: string, description: string }>} */
const LABEL_DEFINITIONS = {
  "documentation": { color: "0075ca", description: "Melhorias ou adicoes de documentacao" },
  "docs-only": { color: "10b981", description: "Via rapida: alteracao exclusiva de documentacao" },
  "area/engine-wasm": { color: "3b82f6", description: "Nucleo CryEngine C++20 compilado para WebAssembly" },
  "area/renderer-ral": { color: "0ea5e9", description: "Pipeline grafico WebGPU / WebGL2 e cena 3D" },
  "area/effects": { color: "06b6d4", description: "Sistema centralizado de efeitos visuais (world/object/entity/ui)" },
  "area/ui-xml": { color: "8b5cf6", description: "Interface XML declarativa, HUD Desktop/Mobile, audio e controles" },
  "area/network": { color: "6366f1", description: "Protocolo Aion Classic 5.0 e cliente WebSocket" },
  "area/server-gateway": { color: "0284c7", description: "Gateway Host Node.js, sessoes, Cloudflare e VFS HTTP 206" },
  "area/launcher-rust": { color: "f97316", description: "Launcher e orquestrador desktop em Rust" },
  "area/android-webview": { color: "16a34a", description: "Container Android WebView APK (Fase 3)" },
  "area/ci": { color: "0f172a", description: "Workflows, testes e automacao GitHub" },
  "kind/bug": { color: "d73a4a", description: "Correcao de bug ou regressao" },
  "kind/feature": { color: "0ea5e9", description: "Nova funcionalidade ou evolucao alinhada ao RoadMap" },
  "kind/perf": { color: "22c55e", description: "Otimizacao de desempenho, memoria WASM ou VRAM" },
  "kind/security": { color: "b91c1c", description: "Correcao ou hardening de seguranca" },
  "kind/refactor": { color: "a855f7", description: "Refatoracao ou organizacao de codigo" },
  "kind/deps": { color: "0369a1", description: "Atualizacao de dependencias" },
  "size/XS": { color: "dcfce7", description: "Alteracao muito pequena (<= 20 linhas)" },
  "size/S": { color: "bbf7d0", description: "Alteracao pequena (<= 100 linhas)" },
  "size/M": { color: "fef08a", description: "Alteracao media (<= 400 linhas)" },
  "size/L": { color: "fed7aa", description: "Alteracao grande (<= 1000 linhas)" },
  "size/XL": { color: "fecaca", description: "Alteracao muito grande (> 1000 linhas)" },
  "bot/approved": { color: "16a34a", description: "Validado e aprovado automaticamente pelo bot" },
  "bot/owner-bypass": { color: "0284c7", description: "Aprovado com imunidade do proprietario/administrador" },
  "bot/needs-attention": { color: "dc2626", description: "Requer ajustes ou revisao manual antes do merge" },
  "dependencies": { color: "0369a1", description: "Pull requests de dependencias" },
  "ci/cd": { color: "475569", description: "Automacao de CI/CD" },
  "triage": { color: "fbca04", description: "Aguardando triagem tecnica" },
};

const BOT_MANAGED_PREFIXES = ["area/", "kind/", "size/", "bot/"];
const BOT_MANAGED_EXACT = new Set(["docs-only", "documentation"]);

function isBotManagedLabel(name) {
  return BOT_MANAGED_EXACT.has(name) || BOT_MANAGED_PREFIXES.some((p) => name.startsWith(p));
}

async function resolveTargetPullRequest(github, owner, repo, workflowRun) {
  const headSha = workflowRun.head_sha;
  const listedHints = Array.isArray(workflowRun.pull_requests) ? workflowRun.pull_requests : [];
  for (const hint of listedHints) {
    if (!hint || !hint.number) continue;
    const { data: pr } = await github.rest.pulls.get({ owner, repo, pull_number: hint.number });
    if (pr && pr.state === "open" && pr.head.sha === headSha) {
      return pr;
    }
  }

  const prs = await github.paginate(github.rest.pulls.list, {
    owner,
    repo,
    state: "open",
    sort: "updated",
    direction: "desc",
    per_page: 50,
  });
  return prs.find((p) => p.head && p.head.sha === headSha) || null;
}

async function loadAnalysisReport(github, owner, repo, workflowRun, core, reportPath) {
  if (reportPath && fs.existsSync(reportPath)) {
    return { report: JSON.parse(fs.readFileSync(reportPath, "utf8")), waitingForChecks: false };
  }

  const headSha = workflowRun.head_sha;
  let checksRun = null;
  if (workflowRun.name === "PR Automated Review & Checks") {
    checksRun = workflowRun;
  } else {
    const { data } = await github.rest.actions.listWorkflowRunsForRepo({
      owner,
      repo,
      head_sha: headSha,
      event: "pull_request",
      per_page: 25,
    });
    const matching = (data.workflow_runs || [])
      .filter((r) => r.name === "PR Automated Review & Checks")
      .sort((a, b) => (b.run_number || 0) - (a.run_number || 0));

    if (matching.length === 0) {
      return { report: null, waitingForChecks: true };
    }
    const latest = matching[0];
    if (latest.status !== "completed") {
      core.info(`Run "${latest.name}" ainda em andamento (${latest.status}) para ${headSha}.`);
      return { report: null, waitingForChecks: true };
    }
    checksRun = latest;
  }

  const { data: arts } = await github.rest.actions.listWorkflowRunArtifacts({
    owner,
    repo,
    run_id: checksRun.id,
  });
  const art = (arts.artifacts || []).find((a) => a.name === "pr-review-report" && !a.expired);
  if (!art) {
    core.warning(`Artefato pr-review-report nao encontrado no run ${checksRun.id}.`);
    return { report: null, waitingForChecks: false };
  }

  const dl = await github.rest.actions.downloadArtifact({
    owner,
    repo,
    artifact_id: art.id,
    archive_format: "zip",
  });
  const tmpZip = path.join(process.env.RUNNER_TEMP || "/tmp", `pr-report-${checksRun.id}.zip`);
  fs.writeFileSync(tmpZip, Buffer.from(dl.data));
  const jsonText = execFileSync("unzip", ["-p", tmpZip, "pr-review-report.json"], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  return { report: JSON.parse(jsonText), waitingForChecks: false };
}

async function ensureLabelsExist(github, owner, repo, labelNames, core) {
  const existing = await github.paginate(github.rest.issues.listLabelsForRepo, {
    owner,
    repo,
    per_page: 100,
  });
  const existingLower = new Set(existing.map((l) => l.name.toLowerCase()));

  for (const name of labelNames) {
    if (existingLower.has(name.toLowerCase())) continue;
    const def = LABEL_DEFINITIONS[name] || {
      color: "64748b",
      description: `Label automatica (${name})`,
    };
    try {
      await github.rest.issues.createLabel({
        owner,
        repo,
        name,
        color: def.color,
        description: def.description,
      });
      existingLower.add(name.toLowerCase());
    } catch (err) {
      if (err && err.status === 422) {
        existingLower.add(name.toLowerCase());
      } else {
        core.info(`Nao foi possivel criar label "${name}": ${err.message}`);
      }
    }
  }
}

async function evaluateCheckRuns(github, owner, repo, headSha, report) {
  const { data } = await github.rest.checks.listForRef({
    owner,
    repo,
    ref: headSha,
    per_page: 100,
  });
  const runs = data.check_runs || [];

  const findLatest = (name) =>
    runs.filter((r) => r.name === name).sort((a, b) => (b.id || 0) - (a.id || 0))[0] || null;

  const commitLintRun = findLatest("Validar Titulo do PR / Commit");
  const nodeCiRun = findLatest("Node.js Test Suite & Env Validation");
  const rustCiRun = findLatest("Rust Launcher Cargo Build");
  const reviewChecksRun = findLatest("Revisao Automatica e Qualidade do PR");

  const failing = [];
  const pending = [];

  for (const r of [reviewChecksRun, commitLintRun, nodeCiRun, rustCiRun]) {
    if (!r) continue;
    if (r.name === "Node.js Test Suite & Env Validation" && !report.needs_node_tests) {
      if (r.status === "completed" && r.conclusion === "failure") failing.push(r.name);
      continue;
    }
    if (r.name === "Rust Launcher Cargo Build" && !report.needs_rust_build) {
      if (r.status === "completed" && r.conclusion === "failure") failing.push(r.name);
      continue;
    }
    if (r.status !== "completed") {
      pending.push(r.name);
    } else if (!["success", "neutral", "skipped"].includes(r.conclusion)) {
      failing.push(`${r.name} (${r.conclusion})`);
    }
  }

  if (report.needs_node_tests && !nodeCiRun) {
    pending.push("Node.js Test Suite & Env Validation");
  }
  if (report.needs_rust_build && !rustCiRun) {
    pending.push("Rust Launcher Cargo Build");
  }

  return { commitLintRun, nodeCiRun, rustCiRun, reviewChecksRun, failing, pending };
}

async function fetchAdvisoryAiSummary(github, owner, repo, prNumber, report, core) {
  const token = process.env.GITHUB_TOKEN;
  if (!token || report.is_bot) return "";
  if ((report.stats?.total_changes || 0) > 1500) return "";

  try {
    const { data: diffText } = await github.rest.pulls.get({
      owner,
      repo,
      pull_number: prNumber,
      mediaType: { format: "diff" },
    });
    const rawDiff = typeof diffText === "string" ? diffText : String(diffText || "");
    if (!rawDiff.trim()) return "";
    const truncated = rawDiff.slice(0, 18000);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const resp = await fetch("https://models.github.ai/inference/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: DEFAULT_AI_MODEL,
          temperature: 0.2,
          max_tokens: 450,
          messages: [
            {
              role: "system",
              content:
                "Voce e o revisor tecnico do projeto AION WEB ENGINE (portabilidade 100% Web em WebAssembly + WebGPU/WebGL2, alvo inicial Aion Classic 5.0). " +
                "Responda em Portugues (PT-BR) sem usar emojis, em ate 4 bullets objetivos, analisando apenas o diff fornecido: " +
                "1) resumo da mudanca, 2) aderencia a linha de desenvolvimento, 3) possiveis bugs/riscos (se houver). Nunca invente erros.",
            },
            {
              role: "user",
              content: `Titulo: ${report.title}\nModo: ${report.is_docs_only ? "Docs-Only" : "Codigo/Geral"}\n\nDiff:\n${truncated}`,
            },
          ],
        }),
      });
      if (!resp.ok) {
        core.info(`GitHub Models indisponivel (${resp.status}) — seguindo com revisao deterministica.`);
        return "";
      }
      const payload = await resp.json();
      return (payload?.choices?.[0]?.message?.content || "").trim();
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    core.info(`Revisao IA opcional ignorada: ${err.message}`);
    return "";
  }
}

function computeDecision({ pr, report, checkState, isOwner, requiresManualOwnerReview }) {
  if (pr.draft) {
    return { decision: "DRAFT", ownerBypassed: false };
  }
  if (isOwner) {
    const hadIssues = !report.passed || checkState.failing.length > 0 || checkState.pending.length > 0;
    return { decision: "APPROVE", ownerBypassed: hadIssues };
  }
  if (requiresManualOwnerReview) {
    return { decision: "MANUAL_REVIEW", ownerBypassed: false };
  }
  if (!report.passed || checkState.failing.length > 0) {
    return { decision: "CHANGES_REQUESTED", ownerBypassed: false };
  }
  if (checkState.pending.length > 0) {
    return { decision: "PENDING", ownerBypassed: false };
  }
  return { decision: "APPROVE", ownerBypassed: false };
}

function buildStickyBody({
  pr,
  report,
  decision,
  ownerBypassed,
  requiresManualOwnerReview,
  appliedLabels,
  checkState,
  titleRenamedTo,
  aiSummary,
  approvePermissionNote,
}) {
  const modeText = report.is_docs_only
    ? "Via Rapida Documentacao (`.md` / docs)"
    : report.needs_node_tests || report.needs_rust_build
    ? "Validacao Proporcional de Codigo"
    : "Validacao Leve de Configuracao / Metadados";

  let statusHeader = "**[AGUARDANDO] Verificacoes em andamento**";
  if (decision === "APPROVE" && ownerBypassed) {
    statusHeader = "**[APROVADO — BYPASS ADMINISTRADOR] Imunidade do Proprietario Aplicada**";
  } else if (decision === "APPROVE") {
    statusHeader = "**[APROVADO] PR Validado e Autorizado Automaticamente pelo Bot**";
  } else if (decision === "MANUAL_REVIEW") {
    statusHeader = "**[REVISAO MANUAL OBRIGATORIA] Alteracao em Workflows/Governanca (.github/)**";
  } else if (decision === "CHANGES_REQUESTED") {
    statusHeader = "**[ATENCAO] Ajustes Necessarios Antes do Merge**";
  } else if (decision === "DRAFT") {
    statusHeader = "**[RASCUNHO] Draft — Aguardando Ready for Review**";
  }

  const statusText = (run, skipReason) => {
    if (skipReason) return `Dispensado (${skipReason})`;
    if (!run) return "Pendente";
    if (run.status !== "completed") return `Em andamento (${run.status})`;
    if (run.conclusion === "success") return "Passou";
    if (run.conclusion === "skipped" || run.conclusion === "neutral") return `${run.conclusion}`;
    return `Falhou (${run.conclusion})`;
  };

  const lines = [
    STICKY_MARKER,
    `### Bot Revisor — AION WEB ENGINE`,
    "",
    `${statusHeader}`,
    "",
    `- **Modo:** ${modeText}`,
    `- **Arquivos / Linhas:** \`${report.stats.files_changed}\` arquivo(s) (\`+${report.stats.additions}\` / \`-${report.stats.deletions}\`)`,
    `- **Labels aplicadas:** ${appliedLabels.map((l) => `\`${l}\``).join(", ")}`,
  ];

  if (titleRenamedTo) {
    lines.push(`- **Titulo padronizado automaticamente:** \`${titleRenamedTo}\``);
  }

  lines.push(
    "",
    "| Verificacao | Status |",
    "| :--- | :--- |",
    `| Revisao Automatica (Sintaxe, Segredos e Linha de Desenvolvimento) | ${report.passed ? "Passou" : "Falhou"} |`,
    `| Titulo Semantico / Fast-Track | ${statusText(checkState.commitLintRun, "")} |`,
    `| Testes Node.js & WASM | ${statusText(checkState.nodeCiRun, report.needs_node_tests ? "" : "via rapida docs/config")} |`,
    `| Build & Testes Launcher Rust | ${statusText(checkState.rustCiRun, report.needs_rust_build ? "" : "sem alteracoes em launcher/")} |`
  );

  if (requiresManualOwnerReview) {
    lines.push(
      "",
      "> [!IMPORTANT]",
      "> Este PR externo modifica workflows, scripts ou `CODEOWNERS` em `.github/`. Por seguranca de repositorio publico, a auto-aprovacao foi bloqueada e requer revisao manual do proprietario (`@kamidaki`)."
    );
  }

  if (report.blocking_issues && report.blocking_issues.length > 0) {
    lines.push("", "#### Pontos Bloqueantes Encontrados");
    for (const issue of report.blocking_issues) {
      lines.push(`- \`${issue.file}:${issue.line || 1}\` (\`${issue.rule}\`): ${issue.message}`);
    }
  }

  if (checkState.failing && checkState.failing.length > 0) {
    lines.push("", "#### Workflows / Checks com Falha");
    for (const f of checkState.failing) {
      lines.push(`- ${f}`);
    }
  }

  if (report.warnings && report.warnings.length > 0) {
    lines.push("", "#### Avisos Nao-Bloqueantes");
    for (const w of report.warnings.slice(0, 10)) {
      lines.push(`- \`${w.file}:${w.line || 1}\`: ${w.message}`);
    }
  }

  if (report.autofix_candidates && report.autofix_candidates.length > 0) {
    lines.push("", "#### Auto-Correcao Disponivel (`/autofix`)");
    if (pr.head?.repo?.fork) {
      lines.push(
        `Detectamos pequenos ajustes de formatacao/EOF em ${report.autofix_candidates.map((f) => `\`${f}\``).join(", ")} (opcional e nao bloqueante).`
      );
    } else {
      lines.push(
        `Comente \`/autofix\` neste PR para corrigir automaticamente espacos/EOF/CRLF em: ${report.autofix_candidates.map((f) => `\`${f}\``).join(", ")}.`
      );
    }
  }

  if (aiSummary) {
    lines.push("", "#### Analise Consultiva (IA)", "", aiSummary);
  }

  if (approvePermissionNote) {
    lines.push("", `> [!NOTE]\n> ${approvePermissionNote}`);
  }

  lines.push("", `<sub>Commit analisado: \`${pr.head.sha.slice(0, 8)}\`</sub>`);
  return lines.join("\n");
}

async function upsertStickyComment(github, owner, repo, prNumber, body) {
  const comments = await github.paginate(github.rest.issues.listComments, {
    owner,
    repo,
    issue_number: prNumber,
    per_page: 100,
  });
  const existing = comments.find((c) => typeof c.body === "string" && c.body.includes(STICKY_MARKER));
  if (existing) {
    await github.rest.issues.updateComment({
      owner,
      repo,
      comment_id: existing.id,
      body,
    });
  } else {
    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: prNumber,
      body,
    });
  }
}

async function run({ github, context, core, reportPath = "" }) {
  const owner = context.repo.owner;
  const repo = context.repo.repo;
  const workflowRun = context.payload.workflow_run;
  if (!workflowRun || workflowRun.event !== "pull_request") {
    return;
  }

  const pr = await resolveTargetPullRequest(github, owner, repo, workflowRun);
  if (!pr) {
    core.info(`Nenhum PR aberto encontrado com head_sha=${workflowRun.head_sha}; encerrando.`);
    return;
  }

  const { report, waitingForChecks } = await loadAnalysisReport(github, owner, repo, workflowRun, core, reportPath);
  if (!report) {
    if (waitingForChecks) {
      core.info("Aguardando conclusao de PR Automated Review & Checks antes de comentar.");
    }
    return;
  }

  // Seguranca: valida integridade do artefato contra PR e commit reais da API GitHub
  if (Number(report.pr_number) !== Number(pr.number) || String(report.head_sha || "") !== String(pr.head.sha || "")) {
    core.warning(`Artefato divergente (report PR #${report.pr_number} / ${report.head_sha} vs PR #${pr.number} / ${pr.head.sha}); abortando auto-revisao.`);
    return;
  }

  // Seguranca: nunca confiar em is_owner vindo de artefato — recalcular sempre via API confiavel
  const liveAuthor = (pr.user?.login || "").toLowerCase();
  const isOwner = Boolean(owner && liveAuthor === owner.toLowerCase());

  // Seguranca: PRs externos que alterem workflows/scripts/CODEOWNERS jamais recebem auto-aprovacao
  let requiresManualOwnerReview = false;
  if (!isOwner) {
    const liveFiles = await github.paginate(github.rest.pulls.listFiles, {
      owner,
      repo,
      pull_number: pr.number,
      per_page: 100,
    });
    requiresManualOwnerReview = liveFiles.some((f) => {
      const low = String(f.filename || "").replace(/\\/g, "/").toLowerCase();
      return low.startsWith(".github/workflows/") || low.startsWith(".github/scripts/") || low === ".github/codeowners";
    });
  }

  let titleRenamedTo = "";
  if (report.is_docs_only && report.suggested_title && pr.title !== report.suggested_title && !requiresManualOwnerReview) {
    try {
      await github.rest.pulls.update({
        owner,
        repo,
        pull_number: pr.number,
        title: report.suggested_title,
      });
      titleRenamedTo = report.suggested_title;
      report.title = report.suggested_title;
    } catch (err) {
      core.info(`Nao foi possivel atualizar titulo do PR #${pr.number}: ${err.message}`);
    }
  }

  const checkState = await evaluateCheckRuns(github, owner, repo, pr.head.sha, report);
  const { decision, ownerBypassed } = computeDecision({
    pr,
    report,
    checkState,
    isOwner,
    requiresManualOwnerReview,
  });

  const desiredManagedLabels = new Set(report.labels || []);
  if (decision === "APPROVE") {
    desiredManagedLabels.add("bot/approved");
    if (ownerBypassed) desiredManagedLabels.add("bot/owner-bypass");
  } else if (decision === "CHANGES_REQUESTED" || decision === "MANUAL_REVIEW") {
    desiredManagedLabels.add("bot/needs-attention");
  }

  const currentLabels = (pr.labels || []).map((l) => l.name);
  const manualLabels = currentLabels.filter((name) => !isBotManagedLabel(name));
  const finalLabels = Array.from(new Set([...manualLabels, ...desiredManagedLabels]));

  await ensureLabelsExist(github, owner, repo, Array.from(desiredManagedLabels), core);
  const sameLabels =
    finalLabels.length === currentLabels.length && finalLabels.every((l) => currentLabels.includes(l));
  if (!sameLabels) {
    await github.rest.issues.setLabels({
      owner,
      repo,
      issue_number: pr.number,
      labels: finalLabels,
    });
  }

  let aiSummary = "";
  if (decision === "APPROVE" || decision === "CHANGES_REQUESTED" || decision === "MANUAL_REVIEW") {
    aiSummary = await fetchAdvisoryAiSummary(github, owner, repo, pr.number, report, core);
  }

  let approvePermissionNote = "";
  if (decision === "APPROVE" || decision === "CHANGES_REQUESTED") {
    const desiredReviewState = decision === "APPROVE" ? "APPROVED" : "CHANGES_REQUESTED";
    const { data: reviews } = await github.rest.pulls.listReviews({
      owner,
      repo,
      pull_number: pr.number,
      per_page: 100,
    });
    const ownForCommit = reviews.filter(
      (r) =>
        r.commit_id === pr.head.sha &&
        r.user &&
        (r.user.login === "github-actions[bot]" || r.user.type === "Bot") &&
        typeof r.body === "string" &&
        r.body.includes(STICKY_MARKER)
    );
    const latestOwn = ownForCommit[ownForCommit.length - 1];
    const alreadySubmitted = latestOwn && latestOwn.state === desiredReviewState;

    if (!alreadySubmitted) {
      const reviewBody =
        decision === "APPROVE"
          ? ownerBypassed
            ? `${STICKY_MARKER}\nAprovado com imunidade de proprietario/administrador para o commit \`${pr.head.sha.slice(0, 8)}\` (ver relatorio consultivo no comentario).`
            : `${STICKY_MARKER}\nAprovado e autorizado automaticamente pelo Bot: todas as validacoes proporcionais passaram para o commit \`${pr.head.sha.slice(0, 8)}\`.`
          : `${STICKY_MARKER}\nRevisao automatica solicitou ajustes antes do merge (ver detalhes no comentario do bot).`;
      try {
        await github.rest.pulls.createReview({
          owner,
          repo,
          pull_number: pr.number,
          commit_id: pr.head.sha,
          event: decision,
          body: reviewBody,
        });
      } catch (err) {
        if (err && err.status === 403) {
          approvePermissionNote =
            "Aprovacao automatica por Actions nao esta habilitada neste repositorio. " +
            "Ative Settings -> Actions -> General -> Allow GitHub Actions to create and approve pull requests.";
          core.info(approvePermissionNote);
        } else {
          core.warning(`Falha ao enviar review automatico (${err.status || "erro"}): ${err.message}`);
        }
      }
    }
  }

  const stickyBody = buildStickyBody({
    pr,
    report,
    decision,
    ownerBypassed,
    requiresManualOwnerReview,
    appliedLabels: finalLabels,
    checkState,
    titleRenamedTo,
    aiSummary,
    approvePermissionNote,
  });
  await upsertStickyComment(github, owner, repo, pr.number, stickyBody);
}

module.exports = { run, buildStickyBody, isBotManagedLabel, computeDecision };
