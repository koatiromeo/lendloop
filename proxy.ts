import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isPrivate = createRouteMatcher(["/app(.*)"]);

// Convenience only: it avoids showing an empty page. The data is protected in convex/.
export default clerkMiddleware(async (auth, request) => {
  if (isPrivate(request)) await auth.protect();
});

export const config = {
  matcher: ["/((?!_next|[^?]*\\.(?:css|js|png|jpg|svg|ico|woff2?)).*)", "/(api|trpc)(.*)"],
};
