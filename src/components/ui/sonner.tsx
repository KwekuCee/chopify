import { Toaster as Sonner } from "sonner";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      position="top-center"
      expand={false}
      visibleToasts={2}
      duration={3200}
      gap={8}
      offset="max(12px, env(safe-area-inset-top))"
      mobileOffset={{
        top: "max(12px, env(safe-area-inset-top))",
        left: "12px",
        right: "12px",
      }}
      className="cg-toaster group"
      icons={{
        success: <CheckCircle2 size={17} className="cg-toast-icon cg-toast-icon-success" />,
        error: <AlertCircle size={17} className="cg-toast-icon cg-toast-icon-error" />,
        warning: <AlertTriangle size={17} className="cg-toast-icon cg-toast-icon-warning" />,
        info: <Info size={17} className="cg-toast-icon cg-toast-icon-info" />,
      }}
      toastOptions={{
        classNames: {
          toast: "cg-mobile-toast",
          title: "cg-mobile-toast-title",
          description: "cg-mobile-toast-desc",
          icon: "cg-mobile-toast-icon-wrap",
          actionButton: "cg-mobile-toast-action",
          cancelButton: "cg-mobile-toast-cancel",
          success: "cg-mobile-toast-success",
          error: "cg-mobile-toast-error",
          warning: "cg-mobile-toast-warning",
          info: "cg-mobile-toast-info",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
