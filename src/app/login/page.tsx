import { signIn } from "./actions";

export default async function Login({ searchParams }: PageProps<"/login">) {
  const { sent, error } = await searchParams;
  return (
    <main className="narrow">
      <h1>PG manager</h1>
      <p className="sub">Sign in with your email. We send you a link, no password needed.</p>
      {sent ? <p className="ok">Check your email for the sign-in link.</p> : (
        <form action={signIn} className="card">
          {error && <p className="err">{String(error)}</p>}
          <label>Email<input name="email" type="email" required autoComplete="email" /></label>
          <button className="p">Send sign-in link</button>
        </form>
      )}
    </main>
  );
}
