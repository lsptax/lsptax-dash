import { Navigate } from "react-router-dom";
import { CLIENT_LOGIN_PATH, clearClientSession, getClientToken } from "@/api/clientPortal";
import { isJwtExpired } from "./ProtectedRoute";

/** Client portal guard. Reads only the clientToken key, never the staff token. */
const ClientProtectedRoute = ({ children }: { children: JSX.Element }) => {
  const token = getClientToken();

  if (!token || isJwtExpired(token)) {
    clearClientSession();
    return <Navigate to={CLIENT_LOGIN_PATH} replace />;
  }

  return children;
};

export default ClientProtectedRoute;
