import { Show, SignInButton } from "@clerk/nextjs";
import Link from "next/link";
import { PublicTools } from "@/components/public-tools";

export default function Home() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <p className="text-lg font-semibold text-leaf">LendLoop</p>
      <section className="py-14 sm:py-20">
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Borrow what you need. Lend what you don&apos;t.
        </h1>
        <p className="mt-4 max-w-xl text-lg text-muted">
          The drill you need for one afternoon is probably in a neighbor&apos;s closet.
        </p>
        <div className="mt-8">
          <Show when="signed-out">
            <SignInButton mode="modal" forceRedirectUrl="/app" signUpForceRedirectUrl="/app">
              <button className="btn">Sign in to lend or borrow</button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link href="/app" className="btn">Open my tools</Link>
          </Show>
        </div>
      </section>
      <section aria-labelledby="available">
        <h2 id="available" className="text-xl font-semibold">Available now</h2>
        <PublicTools />
      </section>
    </main>
  );
}
