import { BrowserRouter, Route, Routes } from "react-router-dom";
import Home from "./pages/Home";
import SitePage from "./pages/SitePage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/site/:slug" element={<SitePage />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
