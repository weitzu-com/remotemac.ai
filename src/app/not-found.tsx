import Link from "next/link";

export default function NotFound() {
  return (
    <main className="rm-wrap rm-content" id="main">
      <div className="rm-intro">
        <h1>Page not found.</h1>
        <p>Return to the homepage to find pilot information and documentation.</p>
      </div>
      <Link className="rm-button" href="/">Back to home</Link>
    </main>
  );
}
