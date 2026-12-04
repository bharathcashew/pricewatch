"use client";

import { useState } from "react";

export default function Login() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (res.ok) window.location.href = "/";
    else setError("That's not it.");
  }

  return (
    <main className="wrap">
      <form className="card login" onSubmit={submit}>
        <h1 style={{ marginBottom: 12 }}>PriceWatch</h1>
        <div className="row">
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            style={{ flex: 1 }}
          />
          <button className="btn">Sign in</button>
        </div>
        {error && <p className="msg err">{error}</p>}
      </form>
    </main>
  );
}
