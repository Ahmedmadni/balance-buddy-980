import { Button } from "@/components/ui/button";

type QueryErrorStateProps = {
  message: string;
  onRetry: () => void;
  retrying?: boolean;
};

export function QueryErrorState({ message, onRetry, retrying = false }: QueryErrorStateProps) {
  return (
    <div role="alert" className="rounded-2xl border border-destructive/30 bg-card p-5 text-center space-y-3">
      <p className="font-semibold">{message}</p>
      <p className="text-sm text-muted-foreground">تحقق من الاتصال ثم حاول مرة أخرى.</p>
      <Button onClick={onRetry} disabled={retrying}>
        {retrying ? "جارٍ إعادة المحاولة..." : "إعادة المحاولة"}
      </Button>
    </div>
  );
}
