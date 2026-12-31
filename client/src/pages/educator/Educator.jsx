import React, { useContext } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { useUser } from '@clerk/clerk-react'
import { AppContext } from '../../context/AppContext'
import SideBar from '../../components/educator/SideBar'
import Navbar from '../../components/educator/Navbar'
import Footer from '../../components/educator/Footer'

const Educator = () => {

    const { isEducator } = useContext(AppContext)
    const { isLoaded, user } = useUser()

    // Only educators can open these pages. The server checks the role as well.
    if (isLoaded && !isEducator && user?.publicMetadata.role !== 'educator') {
        return <Navigate to='/' replace />
    }

    return (
        <div className="text-default min-h-screen bg-white">
            <Navbar />
            <div className='flex'>
                <SideBar />
                <div className='flex-1'>
                    {<Outlet />}
                </div>
            </div>
            <Footer />
        </div>
    )
}

export default Educator