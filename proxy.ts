import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { homeFor, isRole, requiredRolesForPath } from "@/lib/auth/roles";

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

/**
 * Runs before every page and API request:
 *   1. refreshes the Supabase session cookie when the access token is near expiry
 *   2. does an early, optimistic role redirect from the verified JWT claims
 *
 * This is a convenience layer. The authoritative checks are requireRole /
 * requirePageRole (database lookup) and RLS.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    {
      cookieOptions,
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, { ...options, ...cookieOptions });
          }
        },
      },
    },
  );

  // Verifies the token signature (locally when the project uses asymmetric keys).
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims as { user_role?: unknown; must_change_password?: unknown } | undefined;
  const role = isRole(claims?.user_role) ? claims.user_role : null;

  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  const required = requiredRolesForPath(pathname);

  const withCookies = (target: NextResponse) => {
    for (const cookie of response.cookies.getAll()) target.cookies.set(cookie);
    return target;
  };
  const redirectTo = (path: string) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = "";
    return withCookies(NextResponse.redirect(url));
  };

  if (isApi) {
    // API routes answer with JSON errors from requireRole; no redirects here.
    return response;
  }

  if (!role) {
    if (required || pathname === "/change-password") return redirectTo("/login");
    return response;
  }

  if (claims?.must_change_password === true && pathname !== "/change-password") {
    return redirectTo("/change-password");
  }
  if (pathname === "/login" || pathname === "/") {
    return redirectTo(homeFor(role));
  }
  if (required && !required.includes(role)) {
    return redirectTo(homeFor(role));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
