import { Route, Routes } from "react-router-dom"
import Login from "./pages/Login"
import Home from "./pages/Home"


const App = () => {
  return (
    <div className="w-screen h-screen">
      <Routes>
      <Route path="/login" element={<Login /> }/>
      <Route path="/"element={<Home /> }/>
    </Routes>
    </div>
  )
}

export default App