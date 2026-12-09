import { useEffect } from "react";
import { Toaster } from "react-hot-toast";
import { UpdateToastListener } from "./features/updates/UpdateToastListener";
import { useEngineStore } from "./stores/useEngineStore";
import { useAuthStore } from "./stores/useAuthStore";

function EngineRuntimeBridge() {
  useEffect(() => {
    const unsubscribe = useEngineStore.getState().startListening();
    void useAuthStore.getState().refresh();
    return unsubscribe;
  }, []);
  return null;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <EngineRuntimeBridge />
      {children}
      <UpdateToastListener />
      <Toaster
        position="bottom-center"
        gutter={10}
        toastOptions={{
          duration: 6000,
          className: "flex items-center p-4 rounded-2xl bg-n-7 text-n-1 md:-mb-5",
          style: {
            maxWidth: "60%",
          },
        }}
      />
    </>
  );
}
