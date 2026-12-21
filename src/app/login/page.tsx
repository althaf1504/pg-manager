import Link from "next/link";
import { signIn, signUp } from "./actions";

export default async function Login({ searchParams }: PageProps<"/login">) {
  const { mode, error } = await searchParams;
  const isNew = mode === "new";
  return (
    <main className="narrow">
      <h1>PG manager</h1>
      <p className="sub">{isNew ? "Create an owner account." : "Sign in to your owner account."}</p>
      <form action={isNew ? signUp : signIn} className="card">
        {error && <p className="err">{String(error)}</p>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={isNew ? 8 : undefined} autoComplete={isNew ? "new-password" : "current-password"} /></label>
        {isNew && <label>Confirm password<input name="confirm" type="password" required minLength={8} autoComplete="new-password" /></label>}
        <button className="p">{isNew ? "Create account" : "Sign in"}</button>
      </form>
      <p className="sub">
        {isNew ? <>Already have an account? <Link href="/login">Sign in</Link></> : <>New owner? <Link href="/login?mode=new">Create an account</Link></>}
      </p>
    </main>
  );
}
