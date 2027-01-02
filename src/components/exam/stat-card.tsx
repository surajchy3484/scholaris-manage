import { motion } from "framer-motion";
import { Card } from "@/components/ui/card";
import type { LucideIcon } from "lucide-react";

const TONES = {
  primary: "from-primary to-primary-glow text-primary-foreground",
  cyan: "from-dashboard-teal to-dashboard-deep-teal text-dashboard-on-strong",
  sunset: "from-dashboard-jade to-dashboard-deep-teal text-dashboard-on-strong",
  success: "from-dashboard-emerald to-dashboard-teal text-dashboard-on-strong",
  violet: "from-[#333333] to-dashboard-deep-teal text-white",
} as const;

export function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = "primary",
  delay = 0,
}: {
  icon: LucideIcon;
  label: string;
  value: string | number;
  hint?: string;
  tone?: keyof typeof TONES;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      whileHover={{ y: -4 }}
    >
      <Card
        className={`relative h-full min-w-0 overflow-hidden border-none bg-gradient-to-br p-5 shadow-elegant ${TONES[tone]}`}
      >
        <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/15 blur-2xl" />
        <div className="relative">
          <div className="flex items-center gap-2 opacity-85">
            <Icon className="h-4 w-4" />
            <span className="text-[11px] font-medium uppercase tracking-wider">{label}</span>
          </div>
          <div className="mt-2 truncate font-display text-3xl font-bold">{value}</div>
          {hint && <p className="mt-1 truncate text-xs opacity-80">{hint}</p>}
        </div>
      </Card>
    </motion.div>
  );
}
