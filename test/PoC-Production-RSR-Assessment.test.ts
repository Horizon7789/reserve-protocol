import { reset } from '@nomicfoundation/hardhat-network-helpers'
import { expect } from 'chai'
import { ethers } from 'hardhat'
import { forkRpcs } from '#/utils/fork'
import forkBlockNumber from './integration/fork-block-numbers'
import { TestIMain, TestIBasketHandler, TestIStRSR, ERC20Mock } from '../typechain'
import { ZERO_ADDRESS } from '../common/constants'

// ETH+ production deployment after the Reserve v4.2.0 upgrade.
// Main is an existing ERC-1967 proxy, not a locally deployed instance.
const ETH_PLUS_MAIN = '0xb6A7d481719E97e142114e905E86a39a2Fa0dfD2'
const EXPECTED_MAIN_IMPLEMENTATION = '0xc5bf686cfb85786fcfff557297d4aff8f4e15e44'
const EIP1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc'
const OWNER_ROLE = ethers.utils.formatBytes32String('OWNER')

describe('[PRODUCTION FORK] ETH+ v4.2.0 RSR extraction reachability assessment', () => {
  let main: TestIMain
  let assetRegistry: any
  let basketHandler: TestIBasketHandler
  let stRSR: TestIStRSR
  let rsr: ERC20Mock
  let attacker: any

  before(async () => {
    await reset(forkRpcs.mainnet, forkBlockNumber.default)
    ;[attacker] = await ethers.getSigners()

    main = <TestIMain>await ethers.getContractAt('TestIMain', ETH_PLUS_MAIN)

    // Verify that the fork is using the intended deployed proxy and v4.2.0
    // implementation, rather than a locally deployed Reserve instance.
    const implementationWord = await ethers.provider.getStorageAt(
      ETH_PLUS_MAIN,
      EIP1967_IMPLEMENTATION_SLOT
    )
    const implementation = ethers.utils.getAddress('0x' + implementationWord.slice(-40))
    expect(implementation.toLowerCase()).to.equal(
      EXPECTED_MAIN_IMPLEMENTATION.toLowerCase()
    )

    const versionData = await ethers.provider.call({
      to: ETH_PLUS_MAIN,
      data: ethers.utils.id('version()').slice(0, 10),
    })
    const version = ethers.utils.defaultAbiCoder.decode(['string'], versionData)[0]
    expect(version).to.equal('4.2.0')

    const rTokenAddress = await main.rToken()
    const stRSRAddress = await main.stRSR()
    const rsrAddress = await main.rsr()

    assetRegistry = await ethers.getContractAt('IAssetRegistry', await main.assetRegistry())
    basketHandler = <TestIBasketHandler>(
      await ethers.getContractAt('TestIBasketHandler', await main.basketHandler())
    )
    stRSR = <TestIStRSR>await ethers.getContractAt('TestIStRSR', stRSRAddress)
    rsr = <ERC20Mock>await ethers.getContractAt('ERC20Mock', rsrAddress)

    console.log('[PRODUCTION] ETH+ Main proxy:', ETH_PLUS_MAIN)
    console.log('[PRODUCTION] Main implementation:', implementation)
    console.log('[PRODUCTION] Main version:', version)
    console.log('[PRODUCTION] ETH+ RToken:', rTokenAddress)
    console.log('[PRODUCTION] ETH+ StRSR:', stRSRAddress)
    console.log('[PRODUCTION] RSR:', rsrAddress)
  })

  it('confirms the deployed ETH+ v4.2.0 instance is live and holds real staked RSR', async () => {
    const stakedRsr = await rsr.balanceOf(stRSR.address)
    const registrySize = await assetRegistry.size()
    const pluginRegistry = await main.assetPluginRegistry()

    console.log('[PRODUCTION] registered asset count:', registrySize.toString())
    console.log('[PRODUCTION] AssetPluginRegistry:', pluginRegistry)
    console.log('[PRODUCTION] actual RSR held by ETH+ StRSR:', stakedRsr.toString())

    expect(stakedRsr).to.be.gt(0)
    expect(registrySize).to.be.gt(0)
    expect(pluginRegistry).to.not.equal(ZERO_ADDRESS)
  })

  it('rejects an unrelated attacker from registering collateral or replacing the basket', async () => {
    expect(await main.hasRole(OWNER_ROLE, attacker.address)).to.equal(false)

    // These transactions execute only against the local Ethereum fork.
    // No transaction is submitted to Ethereum mainnet.
    await expect(
      assetRegistry.connect(attacker).register(attacker.address)
    ).to.be.reverted

    await expect(
      basketHandler.connect(attacker).setPrimeBasket([], [])
    ).to.be.reverted

    console.log('[PRODUCTION] outsider OWNER role:', await main.hasRole(OWNER_ROLE, attacker.address))
    console.log('[PRODUCTION] outsider register() and setPrimeBasket() both reverted')
  })
})
