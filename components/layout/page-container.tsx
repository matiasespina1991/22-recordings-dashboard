import React from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { Heading } from "../ui/heading";

function PageSkeleton() {
  return (
    <div className="flex flex-1 animate-pulse flex-col gap-4 p-4 md:px-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="bg-muted mb-2 h-8 w-48 rounded" />
          <div className="bg-muted h-4 w-96 rounded" />
        </div>
      </div>
      <div className="bg-muted mt-6 h-40 w-full rounded-lg" />
      <div className="bg-muted h-40 w-full rounded-lg" />
    </div>
  );
}

export default function PageContainer({
  children,
  scrollable = true,
  isloading = false,
  access = true,
  accessFallback,
  pageTitle,
  pageDescription,
  pageHeaderAction,
  className,
  style,
}: {
  children: React.ReactNode;
  scrollable?: boolean;
  isloading?: boolean;
  access?: boolean;
  accessFallback?: React.ReactNode;
  pageTitle?: string;
  pageDescription?: string;
  pageHeaderAction?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  if (!access) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 md:px-6">
        {accessFallback ?? (
          <div className="text-muted-foreground text-center text-lg">
            You do not have access to this page.
          </div>
        )}
      </div>
    );
  }

  const content = isloading ? <PageSkeleton /> : children;

  return scrollable ? (
    <ScrollArea className="h-[calc(100dvh-4rem)] min-h-0 transition-[height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-[calc(100dvh-3rem)]">
      <div
        id="global-page-container"
        className={cn(
          "mx-auto flex w-full max-w-[1280px] min-w-0 flex-1 flex-col p-4 md:px-6",
          className,
        )}
        style={style}
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <Heading
              title={pageTitle ?? ""}
              description={pageDescription ?? ""}
            />
          </div>
          {pageHeaderAction ? <div>{pageHeaderAction}</div> : null}
        </div>
        {content}
      </div>
    </ScrollArea>
  ) : (
    <div
      className={cn(
        "mx-auto flex w-full max-w-[1280px] min-w-0 flex-1 flex-col p-4 md:px-6",
        className,
      )}
      style={style}
    >
      <div className="mb-4 flex items-start justify-between">
        <div>
          <Heading
            title={pageTitle ?? ""}
            description={pageDescription ?? ""}
          />
        </div>
        {pageHeaderAction ? <div>{pageHeaderAction}</div> : null}
      </div>
      {content}
    </div>
  );
}
