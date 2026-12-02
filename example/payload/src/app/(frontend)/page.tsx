export default function Home() {
  return (
    <main>
      <h1>Payload Slug playground</h1>
      <p>Inspect standard, nested-source, and localized slug fields in the native Payload Admin.</p>
      <ul>
        <li>
          <a href="/admin/collections/articles">
            Articles · top-level source, explicit Auto/Manual
          </a>
        </li>
        <li>
          <a href="/admin/collections/case-studies">Case studies · nested hero.title source</a>
        </li>
        <li>
          <a href="/admin/collections/stories">
            Stories · localized slug and persisted mode per locale
          </a>
        </li>
      </ul>
      <p>
        <a href="/admin">Open Payload Admin</a>
      </p>
    </main>
  );
}
