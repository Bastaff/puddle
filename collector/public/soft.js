(() => {
  const ICONS = {
    'node-js': 'Node.js, Node, NodeJS', react: 'React, React.js, ReactJS, React Native', postgresql: 'PostgreSQL, Postgres', sqlite: 'SQLite, SQLite3', tauri: 'Tauri', 'google-cloud': 'Google Cloud, Google Cloud Platform, GCP',
    'google-bigquery': 'Google BigQuery, BigQuery', homebrew: 'Homebrew, Brew', stripe: 'Stripe', terraform: 'Terraform', 'apache-airflow': 'Apache Airflow, Airflow',
  };
  const BY = new Map(Object.entries(ICONS).flatMap(([file, names]) => names.split(', ').map((n) => [n.toLowerCase(), file])));
  const icon = (name) => { const f = BY.get(String(name ?? '').trim().toLowerCase().replace(/\s+v?\d[\d.]*$/, '')); return f ? `/brands/${f}.png?v=2` : null; };
  globalThis.Soft = { icon };
})();
