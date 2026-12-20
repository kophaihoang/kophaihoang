// Reads public GitHub numbers into profile/data/github.json. Runs in GitHub Actions with GITHUB_TOKEN.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN: skipping fetch, cards keep the data they already have.');
  process.exit(0);
}

const { username } = JSON.parse(await readFile(new URL('./config.json', import.meta.url), 'utf8'));

const query = `query($login: String!) {
  user(login: $login) {
    createdAt
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { authorization: `bearer ${token}`, 'user-agent': 'profile-cards' },
  body: JSON.stringify({ query, variables: { login: username } }),
});
const body = await res.json();
if (!res.ok || body.errors) throw new Error(`GitHub GraphQL ${res.status}: ${JSON.stringify(body.errors ?? body)}`);
const u = body.data.user;

const languages = {};
let stars = 0;
for (const repo of u.repositories.nodes) {
  stars += repo.stargazerCount;
  for (const { size, node } of repo.languages.edges) {
    languages[node.name] = languages[node.name] ?? { size: 0, color: node.color };
    languages[node.name].size += size;
  }
}

const cc = u.contributionsCollection;
const data = {
  fetchedAt: new Date().toISOString(),
  createdAt: u.createdAt,
  followers: u.followers.totalCount,
  prs: u.pullRequests.totalCount,
  issues: u.issues.totalCount,
  repos: u.repositories.totalCount,
  stars,
  commits: cc.totalCommitContributions + cc.restrictedContributionsCount,
  contributions: cc.contributionCalendar.totalContributions,
  days: cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays).map((d) => [d.date, d.contributionCount]),
  languages,
};

await mkdir(new URL('./data/', import.meta.url), { recursive: true });
await writeFile(new URL('./data/github.json', import.meta.url), JSON.stringify(data, null, 1));
console.log(`Fetched: ${data.contributions} contributions, ${data.repos} public repos, ${stars} stars.`);
