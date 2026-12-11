import { reset } from '@nomicfoundation/hardhat-network-helpers'
import { expect } from 'chai'
import { ethers } from 'hardhat'
import { forkRpcs } from '#/utils/fork'
import forkBlockNumber from './integration/fork-block-numbers'
import { TestIMain, TestIAssetRegistry, TestIBasketHandler, TestIStRSR, ERC20Mock } from '../typechain'
import { ZERO_ADDRESS } from '../common/constants'

// eUSD's existing Ethereum production deployment. These are proxy addresses,
// not newly deployed contracts. Confirmed from the eUSD deployment/upgrade
// records; the test cross-checks Main's component pointers at the fork block.
const EUSD_MAIN = '0x7697aE4dEf3C3Cd52493Ba3a6F57fc6d8c59108a'
const EUSD_RTOKEN = '0xA0d69E286B938e21CBf7E51D71F6A4c8918f482F'
const EUSD_STRSR = '0x18ba6e33ceb80f077DEb9260c9111e62f21aE7B8'
const RSR = '0x320623b8E4fF03373931769A31Fc52A4E78B5d70'
const OWNER_ROLE = ethers.utils.formatBytes32String('OWNER')

describe('[PRODUCTION FORK] eUSD RSR extraction reachability assessment', () => {
  let main: TestIMain
  let assetRegistry: TestIAssetRegistry
  let basketHandler: TestIBasketHandler
  let stRSR: TestIStRSR
  let rsr: ERC20Mock
  let attacker: any

  before(async () => {
    await reset(forkRpcs.mainnet, forkBlockNumber.default)
    ;[attacker] = await ethers.getSigners()

    main = <TestIMain>await ethers.getContractAt('TestIMain', EUSD_MAIN)
    expect((await main.rToken()).toLowerCase()).to.equal(EUSD_RTOKEN.toLowerCase())
    expect((await main.stRSR()).toLowerCase()).to.equal(EUSD_STRSR.toLowerCase())
    expect((await main.rsr()).toLowerCase()).to.equal(RSR.toLowerCase())

    assetRegistry = <TestIAssetRegistry>(
      await ethers.getContractAt('TestIAssetRegistry', await main.assetRegistry())
    )
    basketHandler = <TestIBasketHandler>(
      await ethers.getContractAt('TestIBasketHandler', await main.basketHandler())
    )
    stRSR = <TestIStRSR>await ethers.getContractAt('TestIStRSR', EUSD_STRSR)
    rsr = <ERC20Mock>await ethers.getContractAt('ERC20Mock', RSR)
  })

  it('confirms the production instance is live and holds real staked RSR', async () => {
    const stakedRsr = await rsr.balanceOf(stRSR.address)
    const registrySize = await assetRegistry.size()
    const pluginRegistry = await main.assetPluginRegistry()

    console.log('[PRODUCTION] eUSD Main:', main.address)
    console.log('[PRODUCTION] eUSD RToken:', await main.rToken())
    console.log('[PRODUCTION] eUSD StRSR:', stRSR.address)
    console.log('[PRODUCTION] registered asset count:', registrySize.toString())
    console.log('[PRODUCTION] AssetPluginRegistry:', pluginRegistry)
    console.log('[PRODUCTION] actual RSR held by StRSR:', stakedRsr.toString())

    expect(stakedRsr).to.be.gt(0)
    expect(registrySize).to.be.gt(0)
    expect(pluginRegistry).to.not.equal(ZERO_ADDRESS)
  })

  it('rejects an unrelated attacker from registering collateral or replacing the basket', async () => {
    expect(await main.hasRole(OWNER_ROLE, attacker.address)).to.equal(false)

    // These calls execute only against the local fork. They do not submit
    // transactions to Ethereum mainnet.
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
