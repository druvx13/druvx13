import { mkdir, writeFile } from "node:fs/promises";

const username = "druvx13";
const apiUrl = "https://api.github.com";
const token = process.env.GITHUB_TOKEN;

if (!token) {
  throw new Error("GITHUB_TOKEN is required to generate the profile stats.");
}

async function github(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...options.headers,
    },
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`GitHub API request failed (${response.status}): ${details}`);
  }

  return response.json();
}

async function getRepositories() {
  const repositories = [];

  for (let page = 1; ; page += 1) {
    const batch = await github(
      `/users/${username}/repos?type=owner&per_page=100&page=${page}`,
    );
    repositories.push(...batch);

    if (batch.length < 100) {
      return repositories;
    }
  }
}

async function getContributions() {
  const to = new Date();
  const from = new Date(to);
  from.setUTCFullYear(from.getUTCFullYear() - 1);

  const result = await github("/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `
        query($login: String!, $from: DateTime!, $to: DateTime!) {
          user(login: $login) {
            contributionsCollection(
              from: $from
              to: $to
            ) {
              restrictedContributionsCount
              contributionCalendar {
                totalContributions
              }
            }
          }
        }
      `,
      variables: {
        login: username,
        from: from.toISOString(),
        to: to.toISOString(),
      },
    }),
  });

  if (result.errors?.length || !result.data?.user) {
    throw new Error(
      `GitHub contribution query failed: ${JSON.stringify(result.errors ?? result)}`,
    );
  }

  const collection = result.data.user.contributionsCollection;
  return Math.max(
    0,
    collection.contributionCalendar.totalContributions -
      collection.restrictedContributionsCount,
  );
}

function escapeXml(value) {
  return String(value).replace(/[<>&"']/g, (character) => {
    const entities = {
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      '"': "&quot;",
      "'": "&apos;",
    };
    return entities[character];
  });
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-US").format(value);
}

function statsSvg(stats) {
  const cards = [
    ["Public repositories", stats.repositories],
    ["Stars on repositories", stats.stars],
    ["Followers", stats.followers],
    ["Contributions (12 mo)", stats.contributions],
  ];
  const cardMarkup = cards
    .map(([label, value], index) => {
      const x = 24 + index * 180;
      return `
        <rect x="${x}" y="66" width="168" height="102" rx="8" fill="#161b22" stroke="#30363d"/>
        <text x="${x + 16}" y="111" class="value">${formatNumber(value)}</text>
        <text x="${x + 16}" y="140" class="label">${escapeXml(label)}</text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="192" viewBox="0 0 760 192" role="img" aria-labelledby="title description">
  <title id="title">GitHub stats for ${username}</title>
  <desc id="description">Public repositories, stars, followers, and public contributions over the last 12 months. Updated ${stats.updated}.</desc>
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .heading { fill: #e6edf3; font-size: 17px; font-weight: 600; }
    .updated { fill: #8b949e; font-size: 11px; }
    .value { fill: #58a6ff; font-size: 24px; font-weight: 600; }
    .label { fill: #8b949e; font-size: 11px; }
  </style>
  <rect width="758" height="190" x="1" y="1" rx="12" fill="#0d1117" stroke="#30363d"/>
  <text x="24" y="34" class="heading">GitHub at a glance</text>
  <text x="736" y="34" text-anchor="end" class="updated">Updated ${stats.updated}</text>${cardMarkup}
</svg>
`;
}

function languagesSvg(languages) {
  const entries = [...languages.entries()].sort(
    ([nameA, countA], [nameB, countB]) =>
      countB - countA || nameA.localeCompare(nameB),
  );
  const top = entries.slice(0, 6);
  const otherCount = entries.slice(6).reduce((sum, [, count]) => sum + count, 0);
  if (otherCount > 0) {
    top.push(["Other", otherCount]);
  }

  const maxCount = Math.max(1, ...top.map(([, count]) => count));
  const rowHeight = 30;
  const height = 80 + Math.max(1, top.length) * rowHeight + 18;
  const colorMap = {
    CSS: "#663399",
    "C#": "#178600",
    Go: "#00add8",
    HTML: "#e34c26",
    Java: "#b07219",
    JavaScript: "#f1e05a",
    PHP: "#777bb4",
    Python: "#3572a5",
    Ruby: "#701516",
    Rust: "#dea584",
    Shell: "#89e051",
    TypeScript: "#3178c6",
    Vue: "#41b883",
  };
  const rows = top.length
    ? top
        .map(([name, count], index) => {
          const y = 95 + index * rowHeight;
          const barWidth = Math.max(3, Math.round((count / maxCount) * 420));
          const color = colorMap[name] ?? "#58a6ff";
          return `
        <text x="24" y="${y}" class="language">${escapeXml(name)}</text>
        <rect x="150" y="${y - 13}" width="420" height="9" rx="4" fill="#21262d"/>
        <rect x="150" y="${y - 13}" width="${barWidth}" height="9" rx="4" fill="${color}"/>
        <text x="592" y="${y - 4}" class="count">${formatNumber(count)} ${count === 1 ? "repo" : "repos"}</text>`;
        })
        .join("")
    : '<text x="24" y="101" class="empty">No public language data available.</text>';
  const description = top.length
    ? top
        .map(([name, count]) => `${name}: ${count} ${count === 1 ? "repo" : "repos"}`)
        .join(", ")
    : "No public language data available.";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="${height}" viewBox="0 0 760 ${height}" role="img" aria-labelledby="title description">
  <title id="title">Top languages across public repositories</title>
  <desc id="description">${escapeXml(description)}</desc>
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .heading { fill: #e6edf3; font-size: 17px; font-weight: 600; }
    .subheading { fill: #8b949e; font-size: 11px; }
    .language { fill: #e6edf3; font-size: 12px; }
    .count, .empty { fill: #8b949e; font-size: 11px; }
  </style>
  <rect width="758" height="${height - 2}" x="1" y="1" rx="12" fill="#0d1117" stroke="#30363d"/>
  <text x="24" y="34" class="heading">Top languages</text>
  <text x="24" y="53" class="subheading">Primary language by original public repository</text>${rows}
</svg>
`;
}

const [profile, repositories, contributions] = await Promise.all([
  github(`/users/${username}`),
  getRepositories(),
  getContributions(),
]);
const originalRepositories = repositories.filter((repository) => !repository.fork);
const languages = new Map();
for (const repository of originalRepositories) {
  if (repository.language) {
    languages.set(
      repository.language,
      (languages.get(repository.language) ?? 0) + 1,
    );
  }
}

const stats = {
  repositories: profile.public_repos,
  stars: repositories.reduce(
    (total, repository) => total + repository.stargazers_count,
    0,
  ),
  followers: profile.followers,
  contributions,
  updated: new Date().toISOString().slice(0, 10),
};

await mkdir("assets", { recursive: true });
await Promise.all([
  writeFile("assets/github-stats.svg", statsSvg(stats)),
  writeFile("assets/top-languages.svg", languagesSvg(languages)),
]);
