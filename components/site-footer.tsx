"use client";

export default function SiteFooter() {
  return (
    <footer className="mt-12 border-t border-slate-100 pt-5 text-center text-xs text-slate-500">
      © {new Date().getFullYear()} Lime Wheels <span aria-hidden="true">🍋‍🟩🛞</span>. All rights reserved. <span aria-label="Australia">🇦🇺</span>
    </footer>
  );
}
